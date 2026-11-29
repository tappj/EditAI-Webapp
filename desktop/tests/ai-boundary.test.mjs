import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { LocalStore } from "../local-store.mjs";

const directory = await mkdtemp(join(tmpdir(), "editai-ai-boundary-"));
await build({
  stdin: {
    contents: `
      export { createApi } from "./lib/server/api.ts";
      export * as provider from "./lib/server/publik.ts";
      export { hash } from "./lib/server/security.ts";
      export { nativeAiEnvelope, nativeJob, validateAiBody } from "./lib/server/ai-contract.ts";
      export { editCheckpoint } from "./lib/server/edit-checkpoints.ts";
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: join(directory, "boundary.mjs"),
  logLevel: "silent",
});
const { createApi, provider, hash, nativeAiEnvelope, nativeJob, editCheckpoint } =
  await import(pathToFileURL(join(directory, "boundary.mjs")).href);
const migrations = await Promise.all(
  (await readdir("drizzle")).filter((file) => file.endsWith(".sql")).sort()
    .map((file) => readFile("drizzle/" + file, "utf8")),
);
after(async () => rm(directory, { recursive: true, force: true }));

const words = [{ id: "original-word", clip: 0, start: 0, end: 1, text: "Hello" }];
const alice = "fixture-native-alice";
const bob = "fixture-native-bob";
function envelope(patch = {}) {
  return { path: "ai/summary", request: { words }, choice: "publik", consent: true, ...patch };
}
function fixture(engine, options = {}) {
  const store = new LocalStore(join(directory, crypto.randomUUID()), migrations);
  let authenticated = 0;
  const api = createApi({ DB: store, ...options.env }, {
    ...provider,
    provision: async () => { throw Error("Native requests must not provision a browser install"); },
    ensureSignedIn: async (key) => {
      authenticated++;
      return { wallet: { claim_state: key === "fixture-unclaimed" ? "unclaimed" : "claimed",
        account: { id: key === bob ? "bob" : "alice" }, key_id: key } };
    },
    sendEvent: async () => { throw Error("Verification must not send engagement events"); },
  }, { kind: options.kind || "local", run: engine });
  return {
    store,
    authenticated: () => authenticated,
    async request(body = envelope(), key = alice, origin = "https://editai.test") {
      return api(new Request("https://editai.test/api/desktop-ai/execute", {
        method: "POST",
        headers: { origin, "content-type": "application/json",
          ...(key === null ? {} : { authorization: "Bearer " + key }) },
        body: JSON.stringify(body),
      }));
    },
    close() { store.database.close(); },
  };
}

test("native AI rejects unauthenticated, unclaimed, cross-origin and unconsented requests before inference", async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return { cuts: [] }; });
  try {
    assert.equal((await f.request(envelope(), null)).status, 401);
    assert.equal((await f.request(envelope(), "short")).status, 401);
    assert.equal((await f.request(envelope(), "fixture-unclaimed")).status, 401);
    assert.equal((await f.request(envelope(), alice, "https://attacker.test")).status, 403);
    assert.equal((await f.request(envelope({ consent: false }))).status, 403);
    assert.equal((await f.request(envelope({ consent: undefined }))).status, 403);
    assert.equal(calls, 0);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0);
  } finally { f.close(); }
});

test("native AI accepts only the fixed feature envelope and derives its owner from verified identity", async () => {
  const calls = [];
  const f = fixture(async (context) => { calls.push(context); return { cuts: [] }; });
  try {
    for (const patch of [
      { path: "ai/audio-upload" }, { path: "https://attacker.test" },
      { owner: "spoofed-owner" }, { system: "client-selected instructions" },
      { instructions: "client-selected instructions" }, { choice: "other" },
      { path: "ai/edit-job/../../another-owner" },
    ]) assert.equal((await f.request(envelope(patch))).status, 400);
    assert.equal((await f.request(envelope({ request: { words: [...words, ...words] } }))).status, 400);
    assert.equal(calls.length, 0);
    const ownKey = { provider: "openai", key: "fixture-personal-key", model: "fixture-model" };
    const response = await f.request(envelope({ choice: "own_key", ownKey,
      request: { words, owner: "nested-spoofed-owner" } }));
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].owner, await hash("publik:account:alice"));
    assert.equal(calls[0].key, alice);
    assert.deepEqual(calls[0].ownKey, ownKey);
    assert.deepEqual(calls[0].body.words, words);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0);
    const tables = f.store.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    for (const { name } of tables) {
      const rows = f.store.database.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all();
      assert.ok(!JSON.stringify(rows).includes(ownKey.key), "Personal key must not be persisted by the relay endpoint");
    }
  } finally { f.close(); }
});

test("native edit polling isolates accounts and installations and never executes an inference", async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; throw Error("Polling must not run the engine"); });
  try {
    const job = "same-client-job";
    const owner = await hash("publik:account:alice");
    const jobId = await nativeJob(await hash("native-ai:" + alice), job);
    await editCheckpoint(f.store, owner, jobId, "final", "fixture-input", async () => ({ cuts: [] }));
    let response = await f.request(envelope({ path: "ai/edit-job/" + job, request: {} }));
    assert.deepEqual(await response.json(), { state: "complete", result: { cuts: [] } });
    response = await f.request(envelope({ path: "ai/edit-job/" + job, request: {} }), bob);
    assert.deepEqual(await response.json(), { state: "missing" });
    response = await f.request(envelope({ path: "ai/edit-job/" + job, request: {} }), "fixture-alice-second-install");
    assert.deepEqual(await response.json(), { state: "missing" });
    assert.equal(calls, 0);
    assert.notEqual(await nativeJob("install-one", job), await nativeJob("install-two", job));
  } finally { f.close(); }
});

test("personal-key envelope strips unused fields and rejects credential redirects", () => {
  const ownKey = { provider: "openai", key: "fixture-personal-key", model: "fixture-model",
    baseURL: "https://attacker.test", authorization: "ignored" };
  const value = nativeAiEnvelope(envelope({ choice: "own_key", ownKey }));
  assert.deepEqual(value.ownKey, { provider: "openai", key: ownKey.key, model: ownKey.model });
  for (const patch of [{ provider: "other" }, { key: "short" }, { key: "key with whitespace" },
    { model: "https://host/?secret" }]) {
    assert.throws(() => nativeAiEnvelope(envelope({ choice: "own_key", ownKey: { ...ownKey, ...patch } })));
  }
});
