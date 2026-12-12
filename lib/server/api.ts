import { assetKey, removeMedia, storedAsset, uploadMedia } from "./media-storage";
import { ACCOUNT_PROJECTS, PROJECT_COUNT_ERROR, PROJECT_MEDIA_BYTES, PROJECT_STORAGE_ERROR, projectMediaBytes } from "../editor/storage-limits.mjs";
import { SUPPORT_BODY_BYTES } from "../support-attachments";
import { onboardingDisplayName } from "../editor/profile";
import * as defaultPublik from "./publik";
import { providerRateLimit } from "./publik";
import { editJobStatus } from "./edit-checkpoints";
import { iosSupportUser, sendSupport, supportReport } from "./support";
import {
  batchAdmissionPrefix, isBatchRoute, issueBatchGrants, readBatchGrant, requireBatchScope, limitFeature, speechRequestLimits,
} from "./batch-quota";

import {
  hash,
  encrypt,
  decrypt,
  sameOrigin,
  jsonBody,
  limit,
  claimEvaMessage,
  evaLimitPrefix,
} from "./security";
import { aiEngine as defaultAiEngine } from "../ai/engine.ts";
import { deleteAiOwner } from "../ai/lifecycle.ts";
import { nativeAiEnvelope, nativeJob, validateAiBody, type AiEngine } from "./ai-contract.ts";
import { validate } from "../editor/model";
import {
  normalizeTranscript,
  isSpeechRecoveryOffset,
  isFocusedSpeechOffset,
  hasAudioSignal,
  NO_AUDIO,
} from "../editor/transcript";
import { validAppearance, validPreset } from "../editor/profile";
import { analyticsConfig, captureProductEvent } from "./product-analytics.ts";
export type ApiEnvironment = {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  SESSION_ENCRYPTION_KEY?: string;
  PUBLIK_APP_TOKEN?: string;
  RESEND_API_KEY?: string;
  SUPPORT_FROM_EMAIL?: string;
  EDITAI_POSTHOG_PILOT_TOKEN?: string;
  EDITAI_POSTHOG_TOKEN?: string;
};
export function createApi(
  env: ApiEnvironment, provider = defaultPublik, aiEngine: AiEngine = defaultAiEngine,
  evaLimit?: false | ((key: string) => Promise<void>),
) {
  async function limitEva(db: D1Database, owner: string, key: string) {
    if (evaLimit === false) return;
    if (evaLimit) await evaLimit(key);
    else await claimEvaMessage(db, owner);
  }
  const {
    ApiError,
    provision,
    readWallet,
    gateScreen,
    ensureSignedIn,
    walletIdentity,
    sendEvent,
    publik,
    safePublikURL,
    MODELS,
    APP_SLUG,
  } = provider;
  const cookieName = "editai_session";
  const connectionCookie = "editai_connection";
  const cookieValue = (req: Request, name: string) =>
    req.headers
      .get("cookie")
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith(name + "="))
      ?.slice(name.length + 1);
  const connectionHeader = (req: Request, token = "") =>
    `${connectionCookie}=${token}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${token ? 31536000 : 0}${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`;
  async function remembered(req: Request, db: D1Database) {
    const token = cookieValue(req, connectionCookie);
    if (!token || !/^[a-f0-9-]{36}$/.test(token)) return null;
    return db
      .prepare(
        "SELECT * FROM sessions WHERE id=? AND expires_at>? AND owner IS NOT NULL",
      )
      .bind(await hash(token), Date.now())
      .first<Session>();
  }
  type Session = {
    id: string;
    install_id: string;
    credential: string | null;
    own_key: string | null;
    choice: string | null;
    owner: string | null;
    expires_at: number;
    last_event: number;
    consent: number;
    telemetry: number;
  };
  function result(body: unknown, status = 200, cookie?: string | string[]) {
    const headers = new Headers({ "cache-control": "no-store" });
    for (const value of Array.isArray(cookie) ? cookie : cookie ? [cookie] : [])
      headers.append("set-cookie", value);
    return Response.json(body, { status, headers });
  }
  const secret = () => env.SESSION_ENCRYPTION_KEY || "";
  async function current(req: Request) {
    const db = env.DB;
    if (!db) throw new ApiError(503, "Project storage is not ready yet.");
    const raw = req.headers
      .get("cookie")
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    let s: Session | null = null;
    let cookie: string | undefined;
    if (raw && /^[a-f0-9-]{36}$/.test(raw))
      s = await db
        .prepare("SELECT * FROM sessions WHERE id=? AND expires_at>?")
        .bind(await hash(raw), Date.now())
        .first<Session>();
    if (!s) {
      const token = crypto.randomUUID(),
        id = await hash(token),
        install = crypto.randomUUID();
      await db
        .prepare(
          "INSERT INTO sessions (id,install_id,created_at,expires_at,last_event,consent,telemetry) VALUES (?,?,?,?,0,0,1)",
        )
        .bind(id, install, Date.now(), Date.now() + 365 * 86400000)
        .run();
      s = (await db
        .prepare("SELECT * FROM sessions WHERE id=?")
        .bind(id)
        .first<Session>())!;
      cookie = `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`;
    }
    return { db, s, cookie };
  }
  async function credential(db: D1Database, s: Session) {
    if (s.credential) return decrypt(s.credential, secret());
    const c = await provision(env.PUBLIK_APP_TOKEN || "", s.install_id);
    s.install_id = c.browser_install_id;
    s.credential = await encrypt(c.key, secret());
    await db
      .prepare("UPDATE sessions SET credential=?,install_id=? WHERE id=?")
      .bind(s.credential, s.install_id, s.id)
      .run();
    return c.key;
  }
  async function identified(db: D1Database, s: Session) {
    const key = await credential(db, s);
    let w;
    try {
      w = (await ensureSignedIn(key, s.choice)).wallet;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await db
          .prepare(
            "UPDATE sessions SET credential=NULL,choice=NULL,owner=NULL,consent=0 WHERE id=?",
          )
          .bind(s.id)
          .run();
      }
      throw e;
    }
    if (w.claim_state !== "claimed")
      throw new ApiError(401, "Sign in with publik to continue.");
    const owner = await bindIdentity(db, s, w);
    return { key, w, owner };
  }
  async function bindIdentity(db: D1Database, s: Session, w: any) {
    const identity = walletIdentity(w);
    const owner = await hash("publik:" + identity.reference);
    if (s.owner !== owner) {
      // A legacy session can carry consent only for its original owner.
      if (s.owner) s.consent = 0;
      await db
        .prepare("UPDATE sessions SET owner=?,consent=? WHERE id=?")
        .bind(owner, s.consent, s.id)
        .run();
      s.owner = owner;
    }
    return owner;
  }
  type AccountPreferences = {
    consent: number | null;
    avatar_preset: string;
    appearance: string | null;
  };
  async function accountPreferences(db: D1Database, s: Session, owner: string) {
    const read = () =>
      db
        .prepare(
          "SELECT consent,avatar_preset,appearance FROM account_preferences WHERE owner=?",
        )
        .bind(owner)
        .first<AccountPreferences>();
    const preferences = await read();
    if (preferences?.consent != null || !s.consent) return preferences;
    await db
      .prepare(
        "INSERT INTO account_preferences (owner,consent) VALUES (?,1) ON CONFLICT(owner) DO UPDATE SET consent=1 WHERE account_preferences.consent IS NULL",
      )
      .bind(owner)
      .run();
    return read();
  }

  function writeConsent(db: D1Database, owner: string, allowed: boolean) {
    return db
      .prepare(
        "INSERT INTO account_preferences (owner,consent) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET consent=excluded.consent",
      )
      .bind(owner, allowed ? 1 : 0);
  }
  function wordsValid(words: any) {
    if (!Array.isArray(words) || !words.length || words.length > 6000)
      throw new ApiError(400, "Choose a transcript of 1–6,000 words.");
    const ids = new Set();
    let prev = -1,
      clip = -1;
    for (const w of words) {
      if (
        typeof w.id !== "string" ||
        ids.has(w.id) ||
        !Number.isInteger(w.clip) ||
        w.clip < clip ||
        !Number.isFinite(w.start) ||
        !Number.isFinite(w.end) ||
        w.start < 0 ||
        w.end <= w.start ||
        w.end > 1800 ||
        typeof w.text !== "string" ||
        w.text.length > 500
      )
        throw new ApiError(400, "Invalid transcript.");
      if (w.clip === clip && w.start < prev)
        throw new ApiError(400, "Transcript is out of order.");
      clip = w.clip;
      prev = w.start;
      ids.add(w.id);
    }
  }
  async function api(req: Request) {
    let responseCookie: string | undefined;
    try {
      sameOrigin(req);
      const path = new URL(req.url).pathname.replace(/^\/api\//, "");
      if (path === "product-analytics") {
        const host = new URL(req.url).hostname;
        const desktop = provider !== defaultPublik && host === "editai.local";
        const config = (desktop || host === "editai.it.com")
          ? analyticsConfig(env.EDITAI_POSTHOG_TOKEN, "production")
          : undefined;
        const capture = config ?? (desktop || ["localhost", "127.0.0.1", "[::1]"].includes(host)
          ? analyticsConfig(env.EDITAI_POSTHOG_PILOT_TOKEN, "test")
          : undefined);
        const raw = cookieValue(req, cookieName);
        const account = capture && req.method === "POST" && raw && /^[a-f0-9-]{36}$/.test(raw)
          ? await env.DB?.prepare("SELECT owner,telemetry FROM sessions WHERE id=? AND expires_at>?")
              .bind(await hash(raw), Date.now())
              .first<Pick<Session, "owner" | "telemetry">>()
          : null;
        return captureProductEvent(
          req, capture, desktop ? "desktop" : "web", account,
          desktop ? req.headers.get("x-editai-analytics-visit") ?? undefined : undefined,
        );
      }
      const batchTicket = req.headers.get("x-editai-batch");
      if (batchTicket !== null && !isBatchRoute(path, req.method))
        throw new ApiError(403, "This action is unavailable for batch editing.");
      if (path === "health")
        return result({
          ok: true,
          app: APP_SLUG,
          authConfigured: !!env.PUBLIK_APP_TOKEN,
          storageConfigured: !!env.DB,
        });
      // Public marketing contact must not provision a Publik installation.
      if (path === "contact" && req.method === "POST") {
        if (!env.DB)
          throw new ApiError(503, "Support is temporarily unavailable.");
        const contactIP = await hash(
          req.headers.get("cf-connecting-ip") || "contact",
        );
        await limit(env.DB, "contact:" + contactIP, 3, 600);
        await limit(env.DB, "contact-daily:" + contactIP, 10, 86400);
        const body = (await jsonBody(req, 24000)) as Record<string, unknown>;
        if (
          !body ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          body.website ||
          body.images !== undefined
        )
          throw new ApiError(
            400,
            "Enter a message up to 5,000 characters and a title up to 140 characters.",
          );
        const report = supportReport(body);
        return result(
          await sendSupport(
            env,
            { ...report, source: "website" },
            "contact-" + contactIP,
            "",
          ),
        );
      }
      if (path === "ios/support" && req.method === "POST") {
        const db = env.DB;
        if (!db) throw new ApiError(503, "Support is temporarily unavailable.");
        await limit(db, "ios-support-ip:" + await hash(req.headers.get("cf-connecting-ip") || "native"), 30, 3600);
        const user = await iosSupportUser(req.headers);
        const owner = await hash("ios:" + user);
        await limit(db, "ios-support:" + owner, 5, 3600);
        return result(await sendSupport(env, supportReport(await jsonBody(req, SUPPORT_BODY_BYTES)), owner, "iOS user"));
      }
      // Native clients relay with their genuine per-user Publik credential.
      // The hosted Resend secret never enters the desktop bundle or renderer.
      if (
        path === "support" &&
        req.method === "POST" &&
        req.headers.has("authorization")
      ) {
        const db = env.DB;
        if (!db) throw new ApiError(503, "Support is temporarily unavailable.");
        await limit(
          db,
          "support-ip:" +
            (await hash(req.headers.get("cf-connecting-ip") || "native")),
          30,
          3600,
        );
        const bearer = req.headers.get("authorization")!;
        if (!/^Bearer [^\s]{12,512}$/.test(bearer))
          throw new ApiError(401, "Sign in to contact support.");
        const { wallet } = await ensureSignedIn(bearer.slice(7), "publik");
        const owner = await hash("publik:" + walletIdentity(wallet).reference);
        await limit(db, "support:" + owner, 5, 3600);
        return result(
          await sendSupport(
            env,
            supportReport(await jsonBody(req, SUPPORT_BODY_BYTES)),
            owner,
            "Desktop user",
          ),
        );
      }
      if (path === "desktop-ai/eva-message" && req.method === "POST") {
        const db = env.DB;
        if (!db) throw new ApiError(503, "Eva is temporarily unavailable.");
        await limit(db, "native-eva-ip:" + await hash(req.headers.get("cf-connecting-ip") || "native"), 150, 60);
        const bearer = req.headers.get("authorization") || "";
        if (!/^Bearer [^\s]{12,512}$/.test(bearer)) throw new ApiError(401, "Sign in with publik to continue.");
        const { wallet } = await ensureSignedIn(bearer.slice(7), null);
        const owner = await hash("publik:" + walletIdentity(wallet).reference);
        await limitEva(db, owner, bearer.slice(7));
        return result({ ok: true });
      }
      if (path === "desktop-ai/execute" && req.method === "POST") {
        const db = env.DB;
        if (!db) throw new ApiError(503, "AI storage is temporarily unavailable.");
        await limit(db, "native-ai-ip:" + await hash(req.headers.get("cf-connecting-ip") || "native"), 150, 60);
        const bearer = req.headers.get("authorization") || "";
        if (!/^Bearer [^\s]{12,512}$/.test(bearer))
          throw new ApiError(401, "Sign in with publik to continue.");
        const envelope = nativeAiEnvelope(await jsonBody(req, 2 * 1024 * 1024 + 4096));
        const key = bearer.slice(7);
        const {wallet} = await ensureSignedIn(key, envelope.choice);
        const owner = await hash("publik:" + walletIdentity(wallet).reference);
        if (envelope.path === "ai/delete-data") {
          await deleteAiOwner(db, owner);
          return result({ok: true});
        }
        const jobPrefix = await hash("native-ai:" + key);
        if (envelope.path.startsWith("ai/edit-job/")) {
          return result(await editJobStatus(db, owner,
            await nativeJob(jobPrefix, envelope.path.slice("ai/edit-job/".length))));
        }
        validateAiBody(envelope.path, envelope.request);
        if (envelope.path === "ai/chat") await limitEva(db, owner, key);
        else await limit(db, "ai-generation:" + owner, 30, 3600);
        const body = {...envelope.request};
        if (typeof body.jobId === "string") body.jobId = await nativeJob(jobPrefix, body.jobId);
        return result(await aiEngine.run({path: envelope.path, body, db, owner, key,
          choice: envelope.choice, ownKey: envelope.ownKey, signal: req.signal}));
      }
      const { db, s, cookie } = await current(req);
      responseCookie = cookie;
      const ip = await hash(req.headers.get("cf-connecting-ip") || s.id);
      const batchStart = path === "batch/start" && req.method === "POST";
      if (batchTicket !== null || batchStart)
        await limit(db, "batch-http:" + ip, 150, 60,
          "EditAI’s batch request limit was reached. Your work is saved.");
      else
        await limit(db, "http:" + ip, 150, 60);
      if (path === "resume" && req.method === "POST") {
        const b = await jsonBody(req);
        const saved = await remembered(req, db);
        if (b.forget === true) {
          if (saved)
            await db
              .prepare("DELETE FROM sessions WHERE id=?")
              .bind(saved.id)
              .run();
          return result({ ok: true }, 200, connectionHeader(req));
        }
        if (!saved?.credential)
          throw new ApiError(
            401,
            "This device has no saved Publik connection. Sign in again.",
          );
        // A remembered connection never grants application access on its own.
        // Explicit resume must re-run the genuine provider gate before binding.
        const wallet = (
          await ensureSignedIn(
            await decrypt(saved.credential, secret()),
            saved.choice,
          )
        ).wallet;
        if (wallet.claim_state !== "claimed")
          throw new ApiError(401, "Reconnect this device with Publik.");
        const owner = await hash("publik:" + walletIdentity(wallet).reference);
        const sameAccount = owner === saved.owner;
        await db
          .prepare(
            "UPDATE sessions SET install_id=?,credential=?,choice=?,owner=?,own_key=?,consent=?,telemetry=? WHERE id=?",
          )
          .bind(
            saved.install_id,
            saved.credential,
            sameAccount ? saved.choice : null,
            owner,
            sameAccount ? saved.own_key : null,
            sameAccount ? saved.consent : 0,
            saved.telemetry,
            s.id,
          )
          .run();
        await db
          .prepare("DELETE FROM sessions WHERE id=?")
          .bind(saved.id)
          .run();
        return result(
          { ok: true },
          200,
          [cookie, connectionHeader(req)].filter((x): x is string => !!x),
        );
      }
      if (path === "session") {
        const saved = !s.credential ? await remembered(req, db) : null;
        if (saved?.credential) {
          // This is an account picker, not an authenticated application session.
          await ensureSignedIn(
            await decrypt(saved.credential, secret()),
            saved.choice,
          );
          return result(
            {
              screen: {
                id: "remembered",
                title: "Welcome back",
                body: "Your saved Publik connection keeps this account’s consent and projects together on this device.",
                buttons: [
                  {
                    action: "resume",
                    label: "Continue with your Publik account",
                  },
                  {
                    action: "switch_account",
                    label: "Use another Publik account",
                  },
                ],
              },
              profile: { consent: false, consentDecided: false },
              claimURL: null,
            },
            200,
            cookie,
          );
        }
        if (Math.random() < 0.05)
          await db.batch([
            db
              .prepare(
                "DELETE FROM sessions WHERE id IN (SELECT id FROM sessions WHERE expires_at<? LIMIT 100)",
              )
              .bind(Date.now()),
            db
              .prepare(
                "DELETE FROM limits WHERE id IN (SELECT id FROM limits WHERE expires_at<? LIMIT 200)",
              )
              .bind(Math.floor(Date.now() / 1000)),
          ]);
        const key = await credential(db, s);
        let w;
        try {
          w = (await ensureSignedIn(key, s.choice)).wallet;
        } catch (e) {
          if (e instanceof ApiError && e.status === 401)
            await db
              .prepare(
                "UPDATE sessions SET credential=NULL,choice=NULL,owner=NULL,consent=0 WHERE id=?",
              )
              .bind(s.id)
              .run();
          throw e;
        }
        const screen = gateScreen(w, s.choice);
        if (w.claim_state === "claimed") await bindIdentity(db, s, w);
        const preferences =
          w.claim_state === "claimed" && s.owner
            ? await accountPreferences(db, s, s.owner)
            : null;
        const savedProfile = s.owner
          ? await db
              .prepare("SELECT name,avatar FROM profiles WHERE owner=?")
              .bind(s.owner)
              .first<{ name: string; avatar: string | null }>()
          : null;
        return result(
          {
            screen,
            profile: {
              displayName: savedProfile?.name || "",
              needsName: !savedProfile?.name?.trim(),
              avatar: savedProfile?.avatar || null,
              handle: w.account?.handle || "",
              ownerId: s.owner,
              identityScope:
                w.claim_state === "claimed"
                  ? walletIdentity(w).scope
                  : "browser",
              plan: w.plan?.label || "No plan",
              usedPercent: w.used_percent,
              remainingPercent: w.remaining_percent,
              prepaidRemainingPercent: w.prepaid_remaining_percent,
              resetsAt: w.resets_at,
              aiProviders: w.ai_providers || [],
              choice: s.choice,
              hasOwnKey: !!s.own_key,
              consent: preferences?.consent === 1,
              consentDecided: preferences?.consent != null,
              avatarPreset: preferences?.avatar_preset || "editAI",
              appearance: preferences?.appearance ?? null,
              telemetry: !!s.telemetry,
            },
            claimURL: screen.claimURL,
          },
          200,
          cookie,
        );
      }
      if (path === "logout" && req.method === "POST") {
        const body = await jsonBody(req);
        const prior = await remembered(req, db);
        if (prior)
          await db
            .prepare("DELETE FROM sessions WHERE id=?")
            .bind(prior.id)
            .run();
        let token = "";
        if (s.credential && s.owner && body.forget !== true) {
          token = crypto.randomUUID();
          // Invalidate the active bearer while preserving its encrypted install.
          await db
            .prepare("UPDATE sessions SET id=?,last_event=0 WHERE id=?")
            .bind(await hash(token), s.id)
            .run();
        } else
          await db.prepare("DELETE FROM sessions WHERE id=?").bind(s.id).run();
        return result({ ok: true }, 200, [
          `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`,
          connectionHeader(req, token),
        ]);
      }
      const { key, w, owner } = await identified(db, s);
      if ((batchStart || batchTicket !== null) && !s.choice)
        throw new ApiError(403, "Choose how to connect AI first.");
      if (batchStart)
        return result(await issueBatchGrants(db, owner, secret(), await jsonBody(req, 25000)));
      const batch = batchTicket === null
        ? undefined
        : await readBatchGrant(db, owner, secret(), batchTicket);
      const batchSource = req.headers.get("x-editai-batch-source");
      if (batch && path.startsWith("ai/")) {
        requireBatchScope(batch.transcribe &&
          (path === "ai/edit" || path.startsWith("ai/edit-job/")
            ? batch.autoCut
            : batchSource !== null && batch.sources.includes(batchSource)));
      }
      if (path === "support" && req.method === "POST") {
        await limit(db, "support:" + owner, 5, 3600);
        const profile = await db
          .prepare("SELECT name FROM profiles WHERE owner=?")
          .bind(owner)
          .first<{ name: string }>();
        return result(
          await sendSupport(
            env,
            supportReport(await jsonBody(req, SUPPORT_BODY_BYTES)),
            owner,
            profile?.name || "",
          ),
        );
      }
      if (path === "choice" && req.method === "POST") {
        const b = await jsonBody(req);
        if (!["publik", "own_key", null].includes(b.choice))
          throw new ApiError(400, "Invalid AI provider.");
        await db
          .prepare("UPDATE sessions SET choice=? WHERE id=?")
          .bind(b.choice, s.id)
          .run();
        return result({ ok: true });
      }
      if (path === "consent" && req.method === "POST") {
        const b = await jsonBody(req);
        if (typeof b.allow !== "boolean")
          throw new ApiError(400, "Choose whether to allow AI processing.");
        await writeConsent(db, owner, b.allow).run();
        return result({ ok: true });
      }
      if (path === "onboarding/name" && req.method === "POST") {
        const body = await jsonBody(req, 1000);
        const name = onboardingDisplayName(body.firstName, body.lastName ?? "");
        if (!name)
          throw new ApiError(
            400,
            "Enter your first name and keep each name within its limit.",
          );
        await db
          .prepare(
            "INSERT INTO profiles (owner,name,updated_at) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at",
          )
          .bind(owner, name, Date.now())
          .run();
        return result({ displayName: name });
      }
      if (path === "settings" && req.method === "POST") {
        const b = await jsonBody(req, 100000);
        const statements: D1PreparedStatement[] = [];
        if (b.displayName !== undefined) {
          if (
            typeof b.displayName !== "string" ||
            !b.displayName.trim() ||
            b.displayName.length > 80 ||
            /[\u0000-\u001f\u007f]/.test(b.displayName) ||
            (b.avatar != null &&
              (typeof b.avatar !== "string" ||
                b.avatar.length > 70000 ||
                !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(
                  b.avatar,
                )))
          )
            throw new ApiError(
              400,
              "Enter a name of 1–80 characters and a valid profile photo.",
            );
          statements.push(
            db
              .prepare(
                "INSERT INTO profiles (owner,name,avatar,updated_at) VALUES (?,?,?,?) ON CONFLICT(owner) DO UPDATE SET name=excluded.name,avatar=excluded.avatar,updated_at=excluded.updated_at",
              )
              .bind(owner, b.displayName.trim(), b.avatar || null, Date.now()),
          );
        }
        if (b.avatarPreset !== undefined || b.appearance !== undefined) {
          if (!validPreset(b.avatarPreset) || !validAppearance(b.appearance))
            throw new ApiError(400, "Invalid appearance.");
          statements.push(
            db
              .prepare(
                "INSERT INTO account_preferences (owner,avatar_preset,appearance) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET avatar_preset=excluded.avatar_preset,appearance=excluded.appearance",
              )
              .bind(owner, b.avatarPreset, b.appearance),
          );
        }
        if (b.ownKey) {
          if (
            typeof b.ownKey !== "string" ||
            b.ownKey.length < 12 ||
            b.ownKey.length > 500
          )
            throw new ApiError(400, "Invalid API key.");
          const encrypted = await encrypt(
            JSON.stringify({
              provider: "openai",
              key: b.ownKey,
              model: "gpt-4o-mini",
            }),
            secret(),
          );
          statements.push(
            db
              .prepare(
                "UPDATE sessions SET own_key=?,choice='own_key' WHERE id=?",
              )
              .bind(encrypted, s.id),
          );
        }
        if (typeof b.consent === "boolean")
          statements.push(writeConsent(db, owner, b.consent));
        if (typeof b.telemetry === "boolean")
          statements.push(
            db
              .prepare("UPDATE sessions SET telemetry=? WHERE id=?")
              .bind(b.telemetry ? 1 : 0, s.id),
          );
        if (statements.length) await db.batch(statements);
        return result({ ok: true });
      }
      if (path === "telemetry" && req.method === "POST") {
        if (!s.choice || !s.telemetry || req.headers.get("dnt") === "1")
          return result({ ok: true, skipped: true });
        const now = Date.now();
        if (s.last_event && now - s.last_event < 1800000)
          return result({ ok: true, skipped: true });
        const event = s.last_event ? "active_session" : "app_opened";
        const sent = await sendEvent(key, s.install_id, event).catch(
          () => false,
        );
        if (sent)
          await db
            .prepare("UPDATE sessions SET last_event=? WHERE id=?")
            .bind(now, s.id)
            .run();
        return result({ ok: sent });
      }
      if (!s.choice) throw new ApiError(403, "Choose how to connect AI first.");
      if (path === "projects" && req.method === "GET")
        return result({
          projects: (
            await db
              .prepare(
                "SELECT id,title,document,updated_at FROM projects WHERE owner=? ORDER BY updated_at DESC LIMIT 200",
              )
              .bind(owner)
              .all()
          ).results,
        });
      if (path.startsWith("projects/") && req.method === "PATCH") {
        const id = path.split("/")[1];
        const { title } = await jsonBody(req);
        if (
          typeof title !== "string" ||
          !title.trim() ||
          title.length > 140 ||
          /[\r\n]/.test(title)
        )
          throw new ApiError(400, "Enter a name of 1–140 characters.");
        const updatedAt = Date.now();
        const update = await db
          .prepare(
            "UPDATE projects SET title=?,updated_at=? WHERE id=? AND owner=?",
          )
          .bind(title.trim(), updatedAt, id, owner)
          .run();
        if (!update.meta.changes) throw new ApiError(404, "Project not found.");
        return result({ updatedAt });
      }
      if (path === "projects" && req.method === "POST") {
        const b = await jsonBody(req, 2 * 1024 * 1024);
        if (batch) requireBatchScope(b?.id === batch.project);
        if (
          typeof b.id !== "string" ||
          !/^[a-f0-9-]{36}$/.test(b.id) ||
          typeof b.title !== "string" ||
          !b.title.trim() ||
          b.title.length > 140
        )
          throw new ApiError(400, "Invalid project.");
        try {
          validate(b.document);
        } catch {
          throw new ApiError(400, "This project document is invalid.");
        }
        const prior = await db
          .prepare("SELECT owner,document FROM projects WHERE id=?")
          .bind(b.id)
          .first<{ owner: string; document: string }>();
        if (prior && prior.owner !== owner)
          throw new ApiError(404, "Project not found.");
        const bytes = projectMediaBytes(b.document.sources);
        if (bytes > PROJECT_MEDIA_BYTES &&
          (!prior || bytes > projectMediaBytes(JSON.parse(prior.document).sources)))
          throw new ApiError(413, PROJECT_STORAGE_ERROR);
        const saved = await db
          .prepare(
            `INSERT INTO projects (id,owner,title,document,updated_at)
             SELECT ?,?,?,?,?
             WHERE EXISTS (SELECT 1 FROM projects WHERE id=? AND owner=?)
               OR (SELECT COUNT(*) FROM projects WHERE owner=?)<?
             ON CONFLICT(id) DO UPDATE SET title=excluded.title,document=excluded.document,updated_at=excluded.updated_at
             WHERE projects.owner=excluded.owner`,
          )
          .bind(b.id, owner, b.title, JSON.stringify(b.document), Date.now(), b.id, owner, owner, ACCOUNT_PROJECTS)
          .run();
        if (!saved.meta.changes) throw new ApiError(409, PROJECT_COUNT_ERROR);
        return result({ ok: true });
      }
      if (path.startsWith("projects/") && req.method === "DELETE") {
        const id = path.split("/")[1];
        const old = await db
          .prepare("SELECT document FROM projects WHERE id=? AND owner=?")
          .bind(id, owner)
          .first<{ document: string }>();
        await db
          .prepare("DELETE FROM projects WHERE id=? AND owner=?")
          .bind(id, owner)
          .run();
        if (old) {
          const remaining = await db
            .prepare("SELECT document FROM projects WHERE owner=?")
            .bind(owner)
            .all<{ document: string }>();
          const used = new Set(
            remaining.results.flatMap((p) =>
              JSON.parse(p.document).sources.map((s: any) => s.id),
            ),
          );
          for (const source of JSON.parse(old.document).sources || []) {
            if (used.has(source.id)) continue;
            await removeMedia(db, env.BUCKET, owner, source.id);
          }
        }
        return result({ ok: true });
      }
      if (path === "account" && req.method === "DELETE") {
        await deleteAiOwner(db, owner);
        const uploads = await db.prepare("SELECT id,token,upload_id FROM asset_uploads WHERE owner=?")
          .bind(owner).all<{ id: string; token: string; upload_id: string | null }>();
        const rows = await db.prepare("SELECT id FROM assets WHERE owner=?")
          .bind(owner).all<{ id: string }>();
        const speechSources = await db.prepare("SELECT DISTINCT source_id FROM speech_jobs WHERE owner=?")
          .bind(owner).all<{ source_id: string }>();
        const originals = new Map(uploads.results.map((row) => [row.id, row.token]));
        const keys = new Set([
          ...uploads.results.map((row) => assetKey(owner, row.id, row.token)),
          ...rows.results.flatMap(({ id }) => [assetKey(owner, id, originals.get(id)), owner + "/" + id + ".alignment"]),
          ...speechSources.results.map((row) => owner + "/" + row.source_id + ".alignment"),
        ]);
        await db.batch([
          db.prepare("DELETE FROM assets WHERE owner=?").bind(owner),
          db.prepare("DELETE FROM asset_uploads WHERE owner=?").bind(owner),
          db.prepare("DELETE FROM limits WHERE id>=? AND id<?")
            .bind(batchAdmissionPrefix(owner), batchAdmissionPrefix(owner) + "~"),
          db.prepare("DELETE FROM limits WHERE id>=? AND id<?")
            .bind(evaLimitPrefix(owner), evaLimitPrefix(owner) + "~"),
          db.prepare("DELETE FROM projects WHERE owner=?").bind(owner),
          db.prepare("DELETE FROM usage WHERE owner=?").bind(owner),
          db.prepare("DELETE FROM speech_jobs WHERE owner=?").bind(owner),
          db.prepare("DELETE FROM profiles WHERE owner=?").bind(owner),
          db
            .prepare("DELETE FROM account_preferences WHERE owner=?")
            .bind(owner),
          db.prepare("DELETE FROM sessions WHERE owner=?").bind(owner),
        ]);
        for (const row of uploads.results) {
          if (row.upload_id && env.BUCKET)
            await env.BUCKET.resumeMultipartUpload(assetKey(owner, row.id, row.token), row.upload_id)
              .abort().catch(() => {});
        }
        const objects = [...keys];
        for (let i = 0; i < objects.length; i += 1000)
          await env.BUCKET?.delete(objects.slice(i, i + 1000));
        return result({ ok: true }, 200, [
          `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure`,
          connectionHeader(req),
        ]);
      }
      if (path.startsWith("assets/")) {
        if (!env.BUCKET)
          throw new ApiError(503, "Media storage is unavailable.");
        const id = path.split("/")[1];
        if (!/^[a-f0-9-]{36}$/.test(id))
          throw new ApiError(400, "Invalid media ID.");
        const action = new URL(req.url).searchParams.get("upload");
        if (batch) requireBatchScope(batch.sources.includes(id) && (req.method !== "DELETE" || action === "abort"));
        if (action || req.method === "PUT") {
          if (!action || action === "start") await limitFeature(db, owner, "upload", 180, batch);
          return result(await uploadMedia(db, env.BUCKET, owner, id, req, s.id));
        }
        if (req.method === "DELETE") {
          const projects = await db.prepare("SELECT document FROM projects WHERE owner=?")
            .bind(owner).all<{ document: string }>();
          if (projects.results.some((p) =>
            JSON.parse(p.document).sources.some((s: { id: string }) => s.id === id)))
            return result({ ok: true, retained: true });
          await removeMedia(db, env.BUCKET, owner, id);
          return result({ ok: true });
        }
        const a = await storedAsset(db, owner, id);
        if (!a) throw new ApiError(404, "Media not found.");
        const headers = new Headers({
          "content-type": a.mime,
          "content-length": String(a.bytes),
          "accept-ranges": "bytes",
          "cache-control": "private, max-age=3600",
          "x-content-type-options": "nosniff",
          "content-disposition": "attachment",
          "content-security-policy": "sandbox; default-src 'none'",
        });
        if (req.method === "HEAD") return new Response(null, { headers });
        if (req.method !== "GET")
          throw new ApiError(405, "Method not available.");
        const range = req.headers.get("range");
        let requested: { offset: number; length: number } | undefined;
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          const start = match?.[1]
            ? Number(match[1])
            : Math.max(0, a.bytes - Number(match?.[2]));
          const end =
            match?.[1] && match[2]
              ? Math.min(a.bytes - 1, Number(match[2]))
              : a.bytes - 1;
          if (
            !match ||
            !Number.isSafeInteger(start) ||
            start > end ||
            start >= a.bytes
          ) {
            headers.set("content-range", `bytes */${a.bytes}`);
            headers.delete("content-length");
            return new Response(null, { status: 416, headers });
          }
          requested = { offset: start, length: end - start + 1 };
          headers.set("content-range", `bytes ${start}-${end}/${a.bytes}`);
          headers.set("content-length", String(requested.length));
        }
        const o = await env.BUCKET.get(assetKey(owner, id, a.token), { range: requested });
        if (!o) throw new ApiError(404, "Media not found.");
        return new Response(o.body, { status: requested ? 206 : 200, headers });
      }
      if (path === "ai/audio-upload" && req.method === "POST") {
        if ((await accountPreferences(db, s, owner))?.consent !== 1)
          throw new ApiError(
            403,
            "Allow AI processing in Settings before sending audio.",
          );
        if (s.choice !== "publik")
          throw new ApiError(
            400,
            "This upload flow requires a publik connection.",
          );
        const b = await jsonBody(req, 10000);
        if (
          !Number.isInteger(b.bytes) ||
          b.bytes < 44 ||
          b.bytes > 32 * 1024 * 1024
        )
          throw new ApiError(
            413,
            "AI audio supports up to 15 minutes per source.",
          );
        await limitFeature(db, owner, "audio-upload", speechRequestLimits["audio-upload"], batch);
        const upload = (
          await publik("/audio/uploads", key, {
            filename: "editai-audio.wav",
            content_type: "audio/wav",
            bytes: b.bytes,
          }).catch((error) => {
            if (error instanceof ApiError || req.signal.aborted) throw error;
            throw new ApiError(502, "Could not prepare the audio upload. Your original video was kept.");
          })
        ).body;
        if (typeof upload?.id !== "string" || !/^upl_[a-zA-Z0-9_-]{1,160}$/.test(upload.id) ||
            typeof upload.upload_url !== "string" || !URL.canParse(upload.upload_url))
          throw new ApiError(502, "Publik did not return a usable audio upload.");
        const url = new URL(upload.upload_url);
        if (
          url.protocol !== "https:" ||
          url.hostname !== "storage.googleapis.com"
        )
          throw new ApiError(502, "publik returned an unexpected upload host.");
        const uploadTicket = await encrypt(
          JSON.stringify({
            owner,
            url: url.href,
            bytes: b.bytes,
            batchJob: batch?.job,
            batchSource: batch ? batchSource : undefined,
            expires: Date.now() + 600000,
          }),
          secret(),
        );
        return result({ id: upload.id, uploadTicket });
      }
      if (path === "ai/audio-put" && req.method === "PUT") {
        if (
          s.choice !== "publik" ||
          (await accountPreferences(db, s, owner))?.consent !== 1
        )
          throw new ApiError(
            403,
            "Connect publik and allow AI processing first.",
          );
        const ticket = req.headers.get("x-upload-ticket") || "";
        if (!ticket || ticket.length > 12000)
          throw new ApiError(400, "Audio upload permission is missing.");
        let upload;
        try {
          upload = JSON.parse(await decrypt(ticket, secret()));
        } catch {
          throw new ApiError(403, "Audio upload permission is invalid.");
        }
        const url = new URL(upload.url);
        if (
          upload.owner !== owner ||
          upload.batchJob !== batch?.job ||
          (batch && upload.batchSource !== batchSource) ||
          upload.expires < Date.now() ||
          url.protocol !== "https:" ||
          url.hostname !== "storage.googleapis.com" ||
          !Number.isInteger(upload.bytes) ||
          upload.bytes < 44 ||
          upload.bytes > 32 * 1024 * 1024
        )
          throw new ApiError(
            403,
            "Audio upload permission expired. Retry transcription.",
          );
        if (!req.body || req.headers.get("content-type") !== "audio/wav")
          throw new ApiError(400, "Choose WAV audio for transcription.");
        const declared = req.headers.get("content-length");
        if (declared && Number(declared) !== upload.bytes)
          throw new ApiError(
            400,
            "Audio upload size changed. Retry transcription.",
          );
        let bytes = 0;
        const bounded = req.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              bytes += chunk.byteLength;
              if (bytes > upload.bytes)
                throw new Error("Audio upload exceeded its size.");
              controller.enqueue(chunk);
            },
            flush() {
              if (bytes !== upload.bytes)
                throw new Error("Audio upload was incomplete.");
            },
          }),
        );
        // Google's signed upload endpoint does not allow browser CORS. Stream the
        // bounded body through this authenticated Worker; never buffer a whole video.
        const sent = await fetch(url, {
          method: "PUT",
          headers: { "content-type": "audio/wav" },
          body:
            typeof FixedLengthStream !== "undefined"
              ? bounded.pipeThrough(new FixedLengthStream(upload.bytes))
              : bounded,
          ...(typeof FixedLengthStream === "undefined"
            ? {
                duplex: "half",
                headers: {
                  "content-type": "audio/wav",
                  "content-length": String(upload.bytes),
                },
              }
            : {}),
          redirect: "manual",
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(120000)]),
        }).catch((error) => {
          if (req.signal.aborted) throw error;
          throw new ApiError(502, "The audio upload connection dropped. Your original video was kept.");
        });
        if (!sent.ok)
          throw new ApiError(
            502,
            "Audio upload failed. Retry; your original video was kept.",
          );
        await sent.body?.cancel();
        return result({ ok: true });
      }
      if (path.startsWith("ai/speech-source/") && req.method === "GET") {
        const sourceId = path.split("/").at(-1)!;
        if (batch) requireBatchScope(sourceId === batchSource);
        if (!/^[a-f0-9-]{36}$/.test(sourceId))
          throw new ApiError(400, "Invalid source.");
        const job = await db
          .prepare(
            "SELECT job_id,status FROM speech_jobs WHERE id=? AND owner=?",
          )
          .bind(owner + ":" + sourceId, owner)
          .first<{ job_id: string | null; status: string }>();
        return result({
          id: job?.job_id || null,
          pending: job?.status === "starting",
          failed: job?.status === "failed",
        });
      }
      if (path === "ai/speech-reset" && req.method === "POST") {
        const b = await jsonBody(req, 10000);
        if (batch) requireBatchScope(b?.sourceId === batchSource);
        if (
          typeof b.sourceId !== "string" ||
          !/^[a-f0-9-]{36}$/.test(b.sourceId)
        )
          throw new ApiError(400, "Invalid source.");
        await db
          .prepare(
            "DELETE FROM speech_jobs WHERE id=? AND owner=? AND status='failed'",
          )
          .bind(owner + ":" + b.sourceId, owner)
          .run();
        return result({ ok: true });
      }
      if (path === "ai/transcription-job" && req.method === "POST") {
        if (
          s.choice !== "publik" ||
          (await accountPreferences(db, s, owner))?.consent !== 1
        )
          throw new ApiError(
            403,
            "Connect publik and allow AI processing first.",
          );
        const b = await jsonBody(req, 10000);
        if (batch) requireBatchScope(b?.sourceId === batchSource);
        if (
          typeof b.uploadId !== "string" ||
          !/^upl_[a-zA-Z0-9_-]{1,160}$/.test(b.uploadId) ||
          typeof b.sourceId !== "string" ||
          !/^[a-f0-9-]{36}$/.test(b.sourceId)
        )
          throw new ApiError(400, "Invalid audio upload.");
        const id = owner + ":" + b.sourceId;
        const existing = await db
          .prepare("SELECT job_id FROM speech_jobs WHERE id=?")
          .bind(id)
          .first<{ job_id: string | null }>();
        if (existing) {
          if (existing.job_id)
            return result({ id: existing.job_id, status: "running" });
          throw new ApiError(
            409,
            "This transcription request is already being created. Retry shortly to resume it; a second job was not started.",
          );
        }
        await limitFeature(db, owner, "transcription", speechRequestLimits.transcription, batch);
        const reservation = await db
          .prepare(
            "INSERT INTO speech_jobs (id,owner,source_id,upload_id,status,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
          )
          .bind(id, owner, b.sourceId, b.uploadId, "starting", Date.now())
          .run();
        if (!reservation.meta.changes)
          throw new ApiError(
            409,
            "Transcription is already being created. Retry shortly.",
          );
        // Persist the returned job even if the browser disconnects during creation.
        // A timeout remains reserved: silently issuing another POST could double bill.
        let job: any;
        try {
          job = (
            await publik(
              "/audio/transcriptions",
              key,
              {
                model: "chirp-3",
                upload_id: b.uploadId,
                response_format: "verbose_json",
                timestamp_granularities: ["word"],
                ...(b.language && /^[a-z]{2}$/.test(b.language)
                  ? { language: b.language }
                  : {}),
              },
              60000,
            )
          ).body;
        } catch (e) {
          if (
            e instanceof ApiError &&
            e.status >= 400 &&
            e.status < 500 &&
            e.status !== 408
          )
            await db
              .prepare("DELETE FROM speech_jobs WHERE id=?")
              .bind(id)
              .run();
          if (e instanceof ApiError || req.signal.aborted) throw e;
          throw new ApiError(502, "EditAI could not confirm the transcription job. Your original video was kept.");
        }
        await db
          .prepare("UPDATE speech_jobs SET job_id=?,status=? WHERE id=?")
          .bind(job.id, job.status || "running", id)
          .run();
        return result({ id: job.id, status: job.status });
      }
      if (path.startsWith("ai/transcription-job/") && req.method === "GET") {
        const id = path.split("/").at(-1)!;
        if (!/^trx_[a-zA-Z0-9_-]{1,160}$/.test(id))
          throw new ApiError(400, "Invalid transcription job.");
        const owned = await db
          .prepare("SELECT id,source_id FROM speech_jobs WHERE job_id=? AND owner=?")
          .bind(id, owner)
          .first<{ id: string; source_id: string }>();
        if (!owned) throw new ApiError(404, "Transcription job not found.");
        if (batch) requireBatchScope(owned.source_id === batchSource);
        const job = (await publik("/audio/transcriptions/" + id, key).catch((error) => {
          if (error instanceof ApiError && error.status === 410)
            return { body: { transcript_deleted: true } };
          throw error;
        })).body;
        if (job?.transcript_deleted) {
          // Recovery can replace a definitively expired job on the next explicit attempt.
          await db
            .prepare("UPDATE speech_jobs SET status='failed' WHERE job_id=? AND owner=?")
            .bind(id, owner)
            .run();
          throw new ApiError(410, "This transcript has expired. Resume editing to transcribe it again.");
        }
        if (typeof job?.status !== "string" || !job.status)
          throw new ApiError(502, "Publik did not return a transcription status. Retry to resume the saved job.");
        if (job.status === "completed" && !Array.isArray(job.words) &&
            !Array.isArray(job.segments) && typeof job.text !== "string")
          throw new ApiError(502, "Publik did not return a readable transcript. Retry to resume the saved job.");
        await db
          .prepare("UPDATE speech_jobs SET status=? WHERE job_id=? AND owner=?")
          .bind(job.status, id, owner)
          .run();
        if (job.status === "failed")
          throw new ApiError(
            502,
            job.error?.message || "Transcription failed.",
          );
        return result({
          id: job.id,
          status: job.status,
          progress: job.progress,
          words: job.status === "completed" ? job.words : undefined,
          segments: job.status === "completed" ? job.segments : undefined,
          text: job.status === "completed" ? job.text : undefined,
        });
      }
      if (path === "ai/transcribe" && req.method === "POST") {
        if ((await accountPreferences(db, s, owner))?.consent !== 1)
          throw new ApiError(
            403,
            "Allow AI processing in Settings before sending audio.",
          );
        if (Number(req.headers.get("content-length")) > 4 * 1024 * 1024)
          throw new ApiError(413, "Choose a shorter audio section.");
        const form = await req.formData();
        const f = form.get("file");
        if (!(f instanceof File) || f.size > 3900000)
          throw new ApiError(413, "Audio section is too large.");
        const alignmentJob = form.get("alignmentJob");
        const focused = form.get("gapRecovery") === "1" &&
          (alignmentJob != null || (batch !== undefined && s.choice === "own_key"));
        if (batch && alignmentJob != null)
          requireBatchScope(form.get("sourceId") === batchSource);
        const offset = Number(form.get("offset")),
          length = Number(form.get("length"));
        if (batch && focused) {
          requireBatchScope(batch.autoCut);
          if (alignmentJob == null && (
            !isFocusedSpeechOffset(offset) || !Number.isFinite(length) ||
            length <= 0 || length > 8 || offset + length > 900 + 0.000001
          )) throw new ApiError(400, "Invalid speech recovery section.");
        }
        let alignmentKey: string | undefined, chunkKey: string | undefined;
        let cachedAlignment:
          { job: string; chunks: Record<string, unknown> } | undefined;
        if (alignmentJob != null) {
          const sourceId = form.get("sourceId");
          if (
            s.choice !== "publik" ||
            typeof alignmentJob !== "string" ||
            !/^trx_[a-zA-Z0-9_-]{1,160}$/.test(alignmentJob) ||
            typeof sourceId !== "string" ||
            !/^[a-f0-9-]{36}$/.test(sourceId) ||
            !(focused ? isFocusedSpeechOffset(offset) : isSpeechRecoveryOffset(offset)) ||
            !Number.isFinite(length) ||
            length <= 0 ||
            length > (focused ? 8 : 100) ||
            offset + length > 900 + 0.000001
          )
            throw new ApiError(400, "Invalid speech recovery section.");
          const original = await db
            .prepare(
              "SELECT job_id FROM speech_jobs WHERE owner=? AND source_id=? AND job_id=? AND status='completed'",
            )
            .bind(owner, sourceId, alignmentJob)
            .first();
          if (!original)
            throw new ApiError(404, "Completed transcription not found.");
          alignmentKey = owner + "/" + sourceId + ".alignment";
          chunkKey =
            offset +
            ":" +
            length +
            ":" +
            String(form.get("language") || "auto");
          const cached = await env.BUCKET?.get(alignmentKey);
          if (cached) {
            const value = (await new Response(cached.body)
              .json()
              .catch(() => null)) as typeof cachedAlignment;
            if (
              value?.job === alignmentJob &&
              value.chunks &&
              typeof value.chunks === "object"
            )
              cachedAlignment = value;
            if (cachedAlignment?.chunks[chunkKey])
              return result(cachedAlignment.chunks[chunkKey]);
          }
          if (!(await hasAudioSignal(f))) throw new ApiError(400, NO_AUDIO);
        }
        const out = new FormData();
        out.set("file", f, f.name);
        out.set("model", "whisper-1");
        out.set("response_format", "verbose_json");
        out.append("timestamp_granularities[]", "word");
        const language = form.get("language");
        if (typeof language === "string" && /^[a-z]{2}$/.test(language))
          out.set("language", language);
        let apiKey = key,
          base = "https://publikhq.com/api/v1";
        if (s.choice === "own_key") {
          if (!s.own_key)
            throw new ApiError(400, "Add your OpenAI key in Settings.");
          apiKey = JSON.parse(await decrypt(s.own_key, secret())).key;
          base = "https://api.openai.com/v1";
        }
        // A cached alignment or a locally rejected audio section never calls
        // the provider. Meter actual recognition independently of edit planning.
        const speechBucket = focused ? "speech-refinement" : "speech-recognition";
        await limitFeature(db, owner, speechBucket, speechRequestLimits[speechBucket], batch);
        const r = await fetch(base + "/audio/transcriptions", {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}` },
          body: out,
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(120000)]),
        });
        const b: any = await r.json().catch(() => ({}));
        if (r.status === 429) throw providerRateLimit(r, s.choice === "own_key" ? "OpenAI" : "Publik");
        if (!r.ok)
          throw new ApiError(
            r.status,
            b.error?.message || "Speech recognition failed.",
            safePublikURL(b.error?.top_up_url),
          );
        if (!Array.isArray(b?.words) && !Array.isArray(b?.segments) && typeof b?.text !== "string")
          throw new ApiError(502, "Speech recognition did not return a readable transcript. Please try again.");
        if (alignmentKey && chunkKey && typeof alignmentJob === "string") {
          let normalized;
          try {
            normalized = normalizeTranscript(b, length);
          } catch {
            throw new ApiError(
              502,
              "Speech could not be aligned. Your original clip is saved. Please try again later.",
            );
          }
          const response = {
            words: normalized,
            segments: [],
            text: normalized.map((w) => w.text).join(" "),
          };
          const cached = cachedAlignment || { job: alignmentJob, chunks: {} };
          cached.chunks[chunkKey] = response;
          await env.BUCKET?.put(alignmentKey, JSON.stringify(cached), {
            httpMetadata: { contentType: "application/json" },
          });
          return result(response);
        }
        return result({
          words: b.words || [],
          segments: b.segments || [],
          text: b.text || "",
        });
      }
      if (path.startsWith("ai/edit-job/") && req.method === "GET") {
        const job = path.slice("ai/edit-job/".length);
        if (batch) requireBatchScope(batch.job === job);
        if (!/^[a-zA-Z0-9:_-]{1,128}$/.test(job))
          throw new ApiError(400, "Invalid saved edit.");
        return result(await editJobStatus(db, owner, job));
      }
      if (path.startsWith("ai/") && req.method === "POST") {
        if ((await accountPreferences(db, s, owner))?.consent !== 1)
          throw new ApiError(
            403,
            "Allow AI processing in Settings before sending transcripts.",
          );
        const b = await jsonBody(req, 2 * 1024 * 1024);
        if (batch) requireBatchScope(batch.job === b?.jobId);
        validateAiBody(path, b);
        if (path === "ai/chat") await limitEva(db, owner, key);
        else await limitFeature(db, owner, "ai-generation", 30, batch);
        const ownKey = s.choice === "own_key" && s.own_key
          ? JSON.parse(await decrypt(s.own_key, secret())) : null;
        return result(await aiEngine.run({path, body: b, db, owner, key,
          choice: s.choice, ownKey, signal: req.signal}));
      }
      throw new ApiError(404, "Not found.");
    } catch (e) {
      if (e instanceof ApiError)
        return result(
          {
            error: e.message,
            ...(e.url ? { url: e.url } : {}),
            ...(e.retryAt ? { retryAt: e.retryAt } : {}),
          },
          e.status,
          responseCookie,
        );
      if (
        e instanceof Error &&
        (e.name === "TimeoutError" ||
          (e.name === "AbortError" && !req.signal.aborted))
      )
        return result(
          {
            error:
              "The AI provider took too long to respond. Your original footage and completed transcription are saved; retry to resume.",
          },
          504,
          responseCookie,
        );
      return result(
        {
          error:
            e instanceof TypeError || e instanceof DOMException
              ? "publik is not reachable. Check your connection."
              : "The request could not finish. Your project was kept.",
        },
        503,
        responseCookie,
      );
    }
  }

  return api;
}
