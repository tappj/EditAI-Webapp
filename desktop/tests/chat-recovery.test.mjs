import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { build } from "esbuild";
import { LocalStore } from "../local-store.mjs";
const publicRoot = fileURLToPath(new URL("../../", import.meta.url));
test("shared web/native chat repairs rejected output, bounds recovery and preserves genuine provider errors", async () => {
  const dir = await mkdtemp(join(tmpdir(), "editai-chat-"));
  await build({
    stdin: {
      contents:
        'export {createApi} from "./lib/server/api.ts"; export * from "./lib/server/security.ts"; export * as provider from "./lib/server/publik.ts";',
      resolveDir: publicRoot,
    },
    outfile: join(dir, "api.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const { createApi, hash, encrypt, provider } = await import(
    pathToFileURL(join(dir, "api.mjs")).href
  );
  const migrations = await Promise.all(
    (await readdir(new URL("../../drizzle/", import.meta.url)))
      .filter((n) => n.endsWith(".sql"))
      .sort()
      .map((n) => readFile(new URL("../../drizzle/" + n, import.meta.url), "utf8")),
  );
  const store = new LocalStore(join(dir, "db"), migrations),
    token = crypto.randomUUID(),
    secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
      "base64",
    );
  store.database
    .prepare(
      "INSERT INTO sessions (id,install_id,credential,choice,created_at,expires_at,consent,telemetry) VALUES (?,?,?,?,?,?,1,0)",
    )
    .run(
      await hash(token),
      crypto.randomUUID(),
      await encrypt("fixture-only", secret),
      "publik",
      Date.now(),
      Date.now() + 60000,
    );
  const env = { DB: store, SESSION_ENCRYPTION_KEY: secret };
  const fixtureProvider = {
      ...provider,
      ensureSignedIn: async (key) => ({
        wallet: {
          claim_state: "claimed",
          account: { id: key === "another-account-key" ? "other-account" : "chat-account" },
          plan: { kind: "plan" },
        },
      }),
  };
  const api = createApi(env, fixtureProvider);
  const segment = {
    id: crypto.randomUUID(),
    source: 0,
    start: 0,
    end: 5,
    speed: 1,
    volume: 1,
  };
  const body = {
    mode: "chat",
    prompt: "Add a title saying Hello",
    messages: [],
    sourceDurations: [5],
    document: { segments: [segment] },
    supportedOperations: ["addText"],
  };
  const before = structuredClone(body);
  const request = (handler = api) =>
    handler(
      new Request("https://editai.test/api/ai/chat", {
        method: "POST",
        headers: {
          origin: "https://editai.test",
          cookie: "editai_session=" + token,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  const originalFetch = globalThis.fetch,
    originalWarn = console.warn;
  const logs = [];
  let mode = "repair",
    calls = [];
  try {
    console.warn = (line) => logs.push(JSON.parse(line));
    globalThis.fetch = async (url, init) => {
      const payload = JSON.parse(init.body);
      calls.push(payload);
      assert.equal(String(url), "https://publikhq.com/api/v1/chat/completions");
      assert.deepEqual(
        payload.response_format.json_schema.schema.properties.operations.items
          .properties.kind.enum,
        ["addText"],
      );
      if (mode === "rate")
        return Response.json({ error: { message: "Upstream limit" } }, {
          status: 429, headers: { "retry-after": "60" },
        });
      if (mode === "payment")
        return Response.json(
          {
            error: {
              message: "Add credits to continue.",
              top_up_url: "https://publikhq.com/wallet",
            },
          },
          { status: 402 },
        );
      const kind =
        mode === "repair" && calls.length > 1 ? "addText" : "unknown";
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                message: "Added your title.",
                generateCaptions: false,
                operations: [{ kind, text: "Hello" }],
              }),
            },
          },
        ],
      });
    };
    const accepted = await request();
    assert.equal(accepted.status, 200);
    const output = await accepted.json();
    assert.equal(output.operations[0].text, "Hello");
    assert.equal(output.operations[0].target, null);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].model, "publik-smart");
    assert.match(calls[1].messages[0].content, /REPAIR:/);
    assert.deepEqual(body, before);
    mode = "invalid";
    calls = [];
    const rejected = await request();
    assert.equal(rejected.status, 502);
    assert.equal(calls.length, 2);
    assert.equal((await rejected.json()).operations, undefined);
    mode = "payment";
    calls = [];
    const payment = await request();
    assert.equal(payment.status, 402);
    assert.equal(calls.length, 1);
    assert.deepEqual(await payment.json(), {
      error: "Add credits to continue.",
      url: "https://publikhq.com/wallet",
    });
    assert.equal(store.database.prepare("SELECT COUNT(*) AS n FROM limits WHERE id LIKE 'eva-message:%'").get().n, 3,
      "internal repair attempts never claim additional messages");
    mode = "rate";
    calls = [];
    const limited = await request();
    assert.equal(limited.status, 429);
    const upstream = await limited.json();
    assert.match(upstream.error, /^Publik reached/);
    assert.ok(upstream.retryAt > Date.now() + 50000);
    assert.equal(calls.length, 1, "provider limits do not retry the paid request");
    store.database.prepare("DELETE FROM limits WHERE id LIKE 'eva-message:%'").run();
    const engine = { run: async () => ({ message: "Done.", operations: [] }) };
    const hosted = createApi(env, fixtureProvider, engine);
    const desktop = (key = "fixture-only", handler = hosted) => handler(
      new Request("https://editai.test/api/desktop-ai/eva-message", {
        method: "POST",
        headers: { origin: "https://editai.test", authorization: "Bearer " + key },
      }),
    );
    for (let i = 0; i < 59; i++) {
      const response = await (i % 2 ? request(hosted) : desktop());
      assert.equal(response.status, 200);
    }
    const lastTwo = await Promise.all([request(hosted), desktop()]);
    assert.deepEqual(lastTwo.map(r => r.status).sort(), [200, 429]);
    assert.ok((await lastTwo.find(r => r.status === 429).json()).retryAt > Date.now());
    assert.equal((await desktop("another-account-key")).status, 200);
    const otherOwner = await hash("publik:account:other-account");
    store.database.prepare("UPDATE limits SET expires_at=0 WHERE id LIKE 'eva-message:%' AND id NOT LIKE ?").run("eva-message:" + otherOwner + ":%");
    assert.equal((await request(hosted)).status, 200, "expired messages release capacity");

    const local = createApi(env, fixtureProvider, engine, false);
    for (let i = 0; i < 62; i++) assert.equal((await request(local)).status, 200);
    assert.ok(
      logs.every(
        (l) =>
          l.event === "ai_reply_rejected" &&
          l.issue === "response.operations[0].kind: unsupported value",
      ),
    );
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    store.database.close();
    await rm(dir, { recursive: true, force: true });
  }
});
