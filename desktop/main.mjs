import { SUPPORT_BODY_BYTES } from "../lib/support-attachments.ts";
import {
  app,
  BrowserWindow,
  protocol,
  ipcMain,
  dialog,
  shell,
  session,
  Menu,
} from "electron";
import { autoUpdater } from "electron-updater";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { join, resolve, relative, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { randomBytes, randomUUID } from "node:crypto";
import { prepareMacInstallation } from "./mac-install.mjs";
import { LocalStore, LocalBucket } from "./local-store.mjs";
import { loadMigrations } from "./migrations.mjs";
import { NativeVideo } from "./native-video.mjs";
import { readVault, writeVault } from "./vault.mjs";
import * as sdk from "./publik.ts";
import * as webPublik from "../lib/server/publik.ts";
import { createApi } from "../lib/server/api.ts";
import { analyticsConfig, captureProductEvent } from "../lib/server/product-analytics.ts";
import { hash, encrypt, jsonBody } from "../lib/server/security.ts";
import { validate } from "../lib/editor/model.ts";
const sourceRoot = dirname(fileURLToPath(import.meta.url));
const bundledRoot = sourceRoot;
const renderer = join(bundledRoot, "renderer");
const binaries = app.isPackaged
  ? join(process.resourcesPath, "bin")
  : resolve(sourceRoot, "../bin");
const binary = (name) =>
  join(binaries, name + (process.platform === "win32" ? ".exe" : ""));
const appOrigin = "editai://app";
// Desktop credentials must always use the real OS vault, including when a test
// driver injects Chromium's mock-keychain switches.
app.commandLine.removeSwitch("use-mock-keychain");
if (app.commandLine.getSwitchValue("password-store") === "basic")
  app.commandLine.removeSwitch("password-store");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "editai",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);
let window,
  store,
  video,
  handler,
  apiCookie = "",
  ready = false,
  screen = null,
  gateResolve;
let analyticsVisitId;
let lastActivity = Date.now();
let backgroundWork = false,
  quitWhenWorkFinishes = false;
const trusted = (event) => {
  if (
    event.sender !== window?.webContents ||
    !event.senderFrame?.url.startsWith(appOrigin + "/")
  )
    throw Error("Untrusted desktop request.");
};
const expose = (name, fn) =>
  ipcMain.handle(name, async (event, ...args) => {
    trusted(event);
    if (!ready) throw Error("Sign in with publik before opening the editor.");
    return fn(...args);
  });
const safeExternal = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" &&
      ["publikhq.com", "github.com"].includes(u.hostname) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
};
const gateUI = {
  show(value, signal) {
    screen = value;
    window.webContents.send("gate:screen", value);
    return new Promise((resolve) => {
      gateResolve = resolve;
      signal.addEventListener(
        "abort",
        () => {
          gateResolve = null;
        },
        { once: true },
      );
    });
  },
  openUrl(url) {
    const allowed = safeExternal(url);
    if (allowed) void shell.openExternal(allowed);
  },
};
async function claimHostedEvaMessage(key) {
  const response = await fetch("https://editai.it.com/api/desktop-ai/eva-message", {
    method: "POST",
    headers: { origin: "https://editai.it.com", authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  }).catch(() => null);
  const body = await response?.json().catch(() => null);
  if (response?.ok && body?.ok === true) return;
  if (response?.status === 429 && typeof body?.error === "string") {
    throw Object.assign(new webPublik.ApiError(429, body.error), {
      retryAt: typeof body.retryAt === "number" ? body.retryAt : undefined,
    });
  }
  if (response?.status === 401) throw new webPublik.ApiError(401, "Sign in with publik to continue.");
  throw new webPublik.ApiError(503, "Eva is temporarily unavailable. Try again shortly.");
}
async function unlockEditor() {
  analyticsVisitId = randomUUID();
  ready = false;
  screen = null;
  await window.loadURL(appOrigin + "/gate.html");
  try {
    const connected = await sdk.ensureSignedIn(gateUI);
    await sdk.flushCredentialStore();
    const vaultFile = join(app.getPath("userData"), "backend.vault.json");
    let state = await readVault(vaultFile);
    if (!state) {
      state = {
        encryptionKey: randomBytes(32).toString("base64"),
        cookie: randomUUID(),
      };
      await writeVault(vaultFile, state);
    }
    apiCookie = "editai_session=" + state.cookie;
    const id = await hash(state.cookie),
      credential = sdk.readCredential();
    const owner = await hash(
      "publik:" + webPublik.walletIdentity(connected.wallet).reference,
    );
    const remembered = store.database
      .prepare(
        "SELECT own_key,telemetry FROM sessions WHERE owner=? ORDER BY created_at DESC LIMIT 1",
      )
      .get(owner);
    store.database
      .prepare(
        "INSERT INTO sessions (id,install_id,credential,choice,owner,created_at,expires_at,last_event,consent,telemetry) VALUES (?,?,?,?,?,?,?,0,0,1) ON CONFLICT(id) DO UPDATE SET credential=excluded.credential,choice=excluded.choice,expires_at=excluded.expires_at,own_key=CASE WHEN sessions.owner=excluded.owner THEN sessions.own_key ELSE NULL END,consent=CASE WHEN sessions.owner=excluded.owner THEN sessions.consent ELSE 0 END,install_id=excluded.install_id,owner=excluded.owner",
      )
      .run(
        id,
        credential.install_id,
        await encrypt(connected.key, state.encryptionKey),
        connected.choice,
        owner,
        Date.now(),
        Date.now() + 365 * 86400000,
      );
    if (remembered)
      store.database
        .prepare(
          "UPDATE sessions SET own_key=COALESCE(own_key,?),telemetry=? WHERE id=? AND owner=?",
        )
        .run(remembered.own_key, remembered.telemetry, id, owner);
    const preference = store.database
      .prepare("SELECT telemetry FROM sessions WHERE id=?")
      .get(id);
    if (preference?.telemetry === 0) process.env.PUBLIK_TELEMETRY = "false";
    const provider = {
      ...webPublik,
      APP_SLUG: sdk.APP_SLUG,
      provision: async () => ({
        ...sdk.readCredential(),
        browser_install_id: sdk.readCredential().install_id,
      }),
      sendEvent: async () => false,
    };
    handler = createApi(
      {
        DB: store,
        BUCKET: new LocalBucket(join(app.getPath("userData"), "backups")),
        SESSION_ENCRYPTION_KEY: state.encryptionKey,
        PUBLIK_APP_TOKEN: process.env.PUBLIK_APP_TOKEN,
        EDITAI_POSTHOG_PILOT_TOKEN: development ? desktopAnalytics?.token : undefined,
        EDITAI_POSTHOG_TOKEN: development ? undefined : desktopAnalytics?.token,
      },
      provider,
      undefined,
      development ? false : claimHostedEvaMessage,
    );
    ready = true;
    await window.loadURL(appOrigin + "/");
    window.show();
    window.focus();
  } catch (error) {
    screen = {
      id: "unreachable",
      title: "Sign in with publik",
      body: String(error.message).replace(
        /\b(?:pk_|pbt_|pat_|sk-)[A-Za-z0-9_.-]+/g,
        "[redacted]",
      ),
      buttons: [{ action: "restart", label: "Retry" }],
    };
    window.webContents.send("gate:screen", screen);
  }
}
// Source runs must never open the installed release's projects or credentials.
const development = !app.isPackaged;
const userDnt = (process.env.DO_NOT_TRACK ?? "").trim().toLowerCase();
let desktopAnalytics;
app.setName(development ? "EditAI Dev" : "EditAI");
app.setPath("userData", join(app.getPath("appData"),
  development ? "EditAI Desktop Development" : "EditAI Desktop"));
if (development) {
  app.setPath("sessionData", app.getPath("userData"));
  process.env.DO_NOT_TRACK = "1";
  process.env.PUBLIK_TELEMETRY = "false";
}
async function startDesktop() {
  if (["", "0", "false"].includes(userDnt)) {
    desktopAnalytics = development
      ? analyticsConfig(process.env.EDITAI_POSTHOG_PILOT_TOKEN, "test")
      : analyticsConfig(
          (await readFile(join(sourceRoot, "posthog-project-token.txt"), "utf8").catch(() => "")).trim(),
          "production",
        );
  }
  try {
    process.env.PUBLIK_APP_TOKEN =
      process.env.PUBLIK_DESKTOP_APP_TOKEN ||
      (await readFile(join(sourceRoot, "publik-app-token.txt"), "utf8")).trim();
  } catch {
    delete process.env.PUBLIK_APP_TOKEN;
  }
  const credentialFile = development
    ? join(app.getPath("userData"), "publik.vault.json")
    : sdk.credentialPath();
  await sdk.configureCredentialStore(
    () => readVault(credentialFile),
    (value) => writeVault(credentialFile, value),
  );
  if (process.env.PUBLIK_SELF_TEST) {
    await sdk.ensureSignedIn();
    await app.quit();
  } else {
    const migrations = await loadMigrations(join(bundledRoot, "migrations"));
    store = new LocalStore(app.getPath("userData"), migrations);
    if (
      store.database
        .prepare(
          "SELECT telemetry FROM sessions ORDER BY created_at DESC LIMIT 1",
        )
        .get()?.telemetry === 0
    )
      process.env.PUBLIK_TELEMETRY = "false";
    window = new BrowserWindow({
      width: 1440,
      height: 1000,
      minWidth: 900,
      minHeight: 650,
      show: false,
      title: development ? "EditAI Dev" : "EditAI",
      backgroundColor: "#ffffff",
      ...(process.platform === "darwin"
        ? {
            titleBarStyle: "hiddenInset",
            trafficLightPosition: { x: 16, y: 18 },
          }
        : {}),
      webPreferences: {
        preload: join(bundledRoot, "preload.cjs"),
        backgroundThrottling: false,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        partition: "persist:editai",
      },
    });
    window.once("ready-to-show", () => window.show());
    window.on("close", (event) => {
      if (backgroundWork) {
        event.preventDefault();
        window.hide();
      }
    });
    app.on("activate", () => {
      if (window && !window.isDestroyed()) window.show();
    });
    expose("work:active", (active) => {
      if (typeof active !== "boolean") throw Error("Invalid work state.");
      backgroundWork = active;
      if (!active && quitWhenWorkFinishes) setImmediate(() => app.quit());
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      const allowed = safeExternal(url);
      if (allowed) void shell.openExternal(allowed);
      return { action: "deny" };
    });
    window.webContents.on("will-navigate", (event, url) => {
      const destination = new URL(url);
      if (
        !ready &&
        destination.protocol === "editai:" &&
        destination.host === "app" &&
        destination.pathname === "/sign-in"
      ) {
        event.preventDefault();
        void unlockEditor();
        return;
      }
      if (!ready && url === appOrigin + "/") {
        event.preventDefault();
        void window.loadURL(appOrigin + "/?signed-out=1");
        return;
      }
      if (
        ![
          appOrigin + "/",
          appOrigin + "/gate.html",
          appOrigin + "/?signed-out=1",
        ].includes(url)
      )
        event.preventDefault();
    });
    const ses = window.webContents.session;
    ses.setPermissionRequestHandler((contents, permission, callback, details) =>
      callback(
        contents === window.webContents &&
          contents.getURL() === appOrigin + "/" &&
          (["media", "clipboard-sanitized-write"].includes(permission) ||
            (permission === "fullscreen" && ready && details?.isMainFrame &&
              details.requestingUrl === appOrigin + "/")),
      ),
    );
    ses.setPermissionCheckHandler(
      (contents, permission, origin, details) =>
        contents === window.webContents &&
        (["media", "clipboard-sanitized-write"].includes(permission) ||
          (permission === "fullscreen" && ready && details?.isMainFrame &&
            origin === appOrigin && contents.getURL() === appOrigin + "/")),
    );
    const csp =
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'";
    ses.protocol.handle("editai", async (req) => {
      const url = new URL(req.url);
      if (
        url.host !== "app" ||
        (req.initiatorOrigin && req.initiatorOrigin !== appOrigin)
      )
        return new Response(null, { status: 403 });
      if (url.pathname.startsWith("/api/")) {
        if (!ready && url.pathname === "/api/product-analytics") {
          const origin = req.headers.get("origin");
          const config = window?.webContents.getURL() === appOrigin + "/gate.html" &&
            (!origin || origin === appOrigin)
            ? desktopAnalytics
            : undefined;
          return captureProductEvent(req, config, "desktop", undefined, analyticsVisitId);
        }
        if (!ready)
          return Response.json(
            { error: "Sign in with publik to continue." },
            { status: 401 },
          );
        const headers = new Headers(req.headers);
        if (url.pathname === "/api/support" && req.method === "POST") {
          // Send through the hosted service; never embed an owner email key here.
          let body;
          try {
            body = JSON.stringify(await jsonBody(req, SUPPORT_BODY_BYTES));
          } catch (error) {
            return Response.json(
              { error: error.message },
              { status: error.status || 400 },
            );
          }
          try {
            return await fetch("https://editai.it.com/api/support", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                origin: "https://editai.it.com",
                authorization: `Bearer ${sdk.readCredential().key}`,
              },
              body,
              signal: AbortSignal.timeout(25000),
              redirect: "error",
            });
          } catch {
            return Response.json(
              {
                error:
                  "Support could not be reached. Your message is still here; please try again.",
              },
              { status: 502 },
            );
          }
        }
        headers.set("origin", "https://editai.local");
        headers.set("cookie", apiCookie);
        if (url.pathname === "/api/product-analytics" && analyticsVisitId)
          headers.set("x-editai-analytics-visit", analyticsVisitId);
        const mutation =
          ["/api/choice", "/api/settings"].includes(url.pathname) &&
          req.method === "POST"
            ? await req.clone().json()
            : null;
        const local = new Request(
          "https://editai.local" + url.pathname + url.search,
          {
            method: req.method,
            headers,
            ...(!["GET", "HEAD"].includes(req.method)
              ? { body: req.body, duplex: "half" }
              : {}),
          },
        );
        const response = await handler(local);
        const out = new Headers(response.headers);
        out.delete("set-cookie");
        if (
          response.ok &&
          url.pathname === "/api/choice" &&
          req.method === "POST"
        ) {
          const b = mutation;
          sdk.setChoice(b.choice);
          await sdk.flushCredentialStore();
        }
        if (
          response.ok &&
          url.pathname === "/api/settings" &&
          req.method === "POST"
        ) {
          const b = mutation;
          if (b.ownKey) {
            sdk.setChoice("own_key");
            await sdk.flushCredentialStore();
          }
          if (typeof b.telemetry === "boolean")
            process.env.PUBLIK_TELEMETRY = b.telemetry ? "true" : "false";
        }
        return new Response(response.body, {
          status: response.status,
          headers: out,
        });
      }
      if (url.pathname.startsWith("/media/")) {
        if (!ready) return new Response(null, { status: 401 });
        try {
          return store.response(url.pathname.split("/").at(-1), req);
        } catch {
          return new Response(null, { status: 404 });
        }
      }
      const file = resolve(
          renderer,
          "." +
            decodeURIComponent(
              url.pathname === "/" ? "/index.html" : url.pathname,
            ),
        ),
        rel = relative(renderer, file);
      if (rel.startsWith("..") || !existsSync(file))
        return new Response(null, { status: 404 });
      const types = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".mp4": "video/mp4",
        ".ttf": "font/ttf",
        ".bin": "application/octet-stream",
        ".wasm": "application/wasm",
        ".mjs": "text/javascript",
        ".onnx": "application/octet-stream",
      };
      return new Response(Readable.toWeb(createReadStream(file)), {
        headers: {
          "content-type": types[extname(file)] || "application/octet-stream",
          "content-security-policy": csp,
        },
      });
    });
    video = new NativeVideo({
      ffmpeg: binary("ffmpeg"),
      ffprobe: binary("ffprobe"),
      noiseModel: join(renderer, "speech", "rnnoise.wasm"),
      store,
      chooseDestination: async () => {
        const folder = app.getPath("downloads");
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        return join(
          folder,
          `EditAI video ${stamp}-${randomUUID().slice(0, 8)}.mp4`,
        );
      },
    });
    expose("account:sign-out", async (forget = false) => {
      ready = false;
      for (const id of video.jobs.keys()) await video.cancel(id);
      if (forget) sdk.forgetCredential();
      else sdk.pauseTelemetry();
      await sdk.flushCredentialStore();
      apiCookie = "";
      handler = null;
      screen = null;
      await window.loadURL(appOrigin + "/?signed-out=1");
    });
    expose("media:retain", (id, path, type) =>
      store.importFile(id, path, type),
    );
    expose("media:write", (id, bytes, type) => store.save(id, bytes, type));
    expose("media:get", (id) => store.media(id));
    expose("media:delete", (ids) => store.remove(ids));
    expose("video:normalize", (bytes) => video.normalize(bytes));
    expose("video:audio", (id, start, length) =>
      video.audio(id, start, length),
    );
    expose("video:clean-audio", (id, duration) => video.cleanAudio(id, duration));
    expose("video:begin", (document, w, h, fps) => {
      validate(document);
      return video.begin(document, w, h, fps);
    });
    expose("video:frame", (id, bytes) => video.frame(id, bytes));
    expose("video:finish", (id) => video.finish(id));
    expose("video:cancel", (id) => video.cancel(id));
    ipcMain.handle("gate:ready", (event) => {
      trusted(event);
      return screen;
    });
    ipcMain.handle("gate:action", (event, action) => {
      trusted(event);
      if (action === "restart" && !gateResolve) return unlockEditor();
      if (!screen?.buttons.some((b) => b.action === action))
        throw Error("Invalid gate action.");
      gateResolve?.(action);
      gateResolve = null;
    });
    ipcMain.on("activity", (event) => {
      trusted(event);
      lastActivity = Date.now();
    });
    sdk.setActivityCheck(
      () =>
        !!window &&
        !window.isDestroyed() &&
        window.isVisible() &&
        window.isFocused() &&
        !window.isMinimized() &&
        Date.now() - lastActivity < 1800000,
    );
    configureUpdates();
    await unlockEditor();
  }
}
function configureUpdates() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on("error", () => {
    /* Manual check reports a redacted error. */
  });
  autoUpdater.on("update-downloaded", async () => {
    const { response } = await dialog.showMessageBox(window, {
      type: "info",
      buttons: ["Restart and install", "Later"],
      defaultId: 1,
      message: "An EditAI update is ready.",
      detail: "Save your work before restarting.",
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  const check = async () => {
    try {
      if (!app.isPackaged)
        throw Error("Updates are available in the installed release.");
      const result = await autoUpdater.checkForUpdates();
      if (!result?.isUpdateAvailable) {
        await dialog.showMessageBox(window, {
          message: "EditAI is up to date.",
        });
        return;
      }
      const { response } = await dialog.showMessageBox(window, {
        message: "A new EditAI version is available.",
        buttons: ["Download update", "Later"],
        defaultId: 1,
      });
      if (response === 0) await autoUpdater.downloadUpdate();
    } catch {
      await dialog.showMessageBox(window, {
        type: "info",
        message: "No verified update is available right now.",
        detail: "Try again later. Your current installation is unchanged.",
      });
    }
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
      {
        label: "File",
        submenu: [
          { label: "Check for updates…", click: check },
          { type: "separator" },
          { role: process.platform === "darwin" ? "close" : "quit" },
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
      {
        role: "help",
        submenu: [
          {
            label: "Third-party licenses",
            click: () => shell.openPath(join(bundledRoot, "notices")),
          },
        ],
      },
    ]),
  );
}
if (!process.env.PUBLIK_SELF_TEST && !app.requestSingleInstanceLock())
  app.exit(0);
app.on("second-instance", () => {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
});
app
  .whenReady()
  .then(async () => {
    if (
      !process.env.PUBLIK_SELF_TEST &&
      !(await prepareMacInstallation({ app, dialog }))
    )
      return;
    await startDesktop();
  })
  .catch((error) => {
    console.error(
      "Desktop startup failed:",
      String(error.message).replace(
        /\b(?:pk_|pbt_|pat_|sk-)[A-Za-z0-9_.-]+/g,
        "[redacted]",
      ),
    );
    app.exit(1);
  });
app.on("window-all-closed", () => app.quit());
let quitAfterCleanup = false;
app.on("before-quit", (event) => {
  if (backgroundWork) {
    event.preventDefault();
    quitWhenWorkFinishes = true;
    window?.hide();
    return;
  }
  if (quitAfterCleanup || !video?.jobs.size) return;
  event.preventDefault();
  quitAfterCleanup = true;
  Promise.all(
    [...video.jobs.keys()].map((id) => video.cancel(id).catch(() => {})),
  ).finally(() => app.quit());
});
