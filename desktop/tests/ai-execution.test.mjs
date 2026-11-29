import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const serviceRoot = fileURLToPath(new URL("../../", import.meta.url));
const publicRoot = serviceRoot;
const { LocalStore } = await import(pathToFileURL(join(publicRoot, "desktop/local-store.mjs")).href);
const directory = await mkdtemp(join(tmpdir(), "editai-private-worker-fixture-"));
await build({
  stdin: {
    contents: `
      export { createApi } from "./lib/server/api.ts";
      export { hash } from "./lib/server/security.ts";
      export { nativeJob } from "./lib/server/ai-contract.ts";
      export { ownerGeneration, deleteAiOwner, generationDatabase } from "./lib/ai/lifecycle.ts";
      export { newDocument, newSegment, applyOperations } from ${JSON.stringify(join(publicRoot, "lib/editor/model.ts"))};
    `,
    resolveDir: serviceRoot,
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: join(directory, "worker.mjs"),
  logLevel: "silent",
});
const { createApi, hash, nativeJob, newDocument, newSegment, applyOperations, ownerGeneration, deleteAiOwner, generationDatabase } =
  await import(pathToFileURL(join(directory, "worker.mjs")).href);
const migrations = await Promise.all((await readdir(join(serviceRoot, "drizzle")))
  .filter(file => file.endsWith(".sql")).sort()
  .map(file => readFile(join(serviceRoot, "drizzle", file), "utf8")));
after(async () => rm(directory, { recursive: true, force: true }));

const alice = "fixture-private-alice";
const bob = "fixture-private-bob";
const secondAlice = "fixture-private-alice-second-install";
const words = ["We", "made", "this", "useful", "tool."].map((text, i) =>
  ({ id: "source-word-" + i, clip: 0, start: i, end: i + 0.6, text }));
const summary = { summary: "A useful tool.", hook: "Introduces the tool.", highlights: ["00:00 A useful tool"] };
function chatFixture() {
  const document = newDocument();
  document.sources = [{ id: crypto.randomUUID(), name: "fixture.mp4", duration: 5,
    width: 720, height: 1280, kind: "video", mime: "video/mp4" }];
  document.segments = [{ ...newSegment(0, 5), source: 0 }];
  document.words = structuredClone(words);
  return { mode: "chat", prompt: "Lower the volume", messages: [], document,
    selectedClipID: document.segments[0].id, sourceDurations: [5], supportedOperations: ["volume"] };
}
function envelope(path, request, patch = {}) {
  return { path, request, choice: "publik", ownKey: null, consent: true, ...patch };
}
async function withFixture(run, answer = () => summary) {
  const store = new LocalStore(join(directory, crypto.randomUUID()), migrations);
  const originalFetch = globalThis.fetch;
  const modelCalls = [];
  let walletCalls = 0;
  globalThis.fetch = async (url, init = {}) => {
    const address = String(url);
    const authorization = new Headers(init.headers).get("authorization");
    if (address === "https://publikhq.com/api/v1/wallet") {
      walletCalls++;
      return Response.json({ claim_state: authorization === "Bearer fixture-unclaimed" ? "unclaimed" : "claimed",
        key_id: authorization?.slice(7), account: { id: authorization === "Bearer " + bob ? "bob" : "alice" },
        plan: { kind: "none" } });
    }
    assert.ok(["https://publikhq.com/api/v1/chat/completions", "https://api.openai.com/v1/chat/completions"].includes(address),
      "Only official wallet and model endpoints may be contacted by this fixture");
    const body = JSON.parse(init.body);
    modelCalls.push({ url: address, authorization, body, signal: init.signal });
    const value = await answer(body, modelCalls.length, address, init.signal);
    if (value instanceof Response) return value;
    return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }] });
  };
  const f = {
    store, modelCalls, walletCalls: () => walletCalls,
    async request(body, key = alice, origin = "https://private-ai.test") {
      return createApi({ DB: store })(new Request("https://private-ai.test/api/desktop-ai/execute", {
        method: "POST", headers: { origin, "content-type": "application/json",
          ...(key ? { authorization: "Bearer " + key } : {}) }, body: JSON.stringify(body),
      }));
    },
  };
  try { await run(f); }
  finally { globalThis.fetch = originalFetch; store.database.close(); }
}
function noPrivateDetails(value, calls) {
  const text = JSON.stringify(value);
  assert.ok(!text.includes("role\":\"system"), "Response must not contain system messages");
  assert.ok(!text.includes("You are EditAI"), "Response must not contain private instructions");
  for (const call of calls) {
    assert.ok(!text.includes(call.body.messages[0].content), "Response must not echo a model system message");
  }
}

test("integrated AI API runs summary and chat through private instructions and returns validated edits only", async () => {
  const chat = chatFixture();
  const original = structuredClone(chat.document);
  await withFixture(async f => {
    let response = await f.request(envelope("ai/summary", { words }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), summary);
    response = await f.request(envelope("ai/chat", chat));
    assert.equal(response.status, 200);
    const edits = await response.json();
    assert.equal(edits.operations.length, 1);
    assert.equal(edits.operations[0].kind, "volume");
    assert.equal(edits.operations[0].target, chat.document.segments[0].id);
    assert.equal(edits.operations[0].value, 0.5);
    const result = applyOperations(chat.document, edits.operations);
    assert.equal(result.segments[0].volume, 0.5);
    assert.deepEqual(result.words, original.words);
    assert.deepEqual(chat.document, original);
    assert.equal(f.modelCalls.length, 2);
    assert.ok(f.modelCalls[0].body.messages[0].content.includes("Summarize this video"), "Summary instructions must be produced inside the service");
    assert.ok(f.modelCalls[1].body.messages[0].content.includes("You are EditAI"), "Eva instructions must be produced inside the service");
    for (const call of f.modelCalls) {
      assert.equal(call.body.messages[0].role, "system");
      assert.ok(call.body.messages[0].content.includes("OUTPUT JSON SCHEMA"), "Model requests must include the output contract");
      assert.ok(["publik-fast", "publik-balanced", "publik-smart"].includes(call.body.model));
      assert.equal(call.authorization, "Bearer " + alice);
      assert.ok(!("temperature" in call.body), "Unrelated chat and summary sampling stays unchanged");
    }
    noPrivateDetails(edits, f.modelCalls);
  }, body => body.response_format.json_schema.schema.properties.summary ? summary :
    { message: "Lowered the volume.", generateCaptions: false, captionFormat: null,
      operations: [{ kind: "volume", target: chat.document.segments[0].id, value: 0.5 }],
      captionPhrases: [], referenceLayouts: [] });
});

test("integrated selection executes review passes, preserves source IDs and reuses owner/install-scoped saved jobs", async () => {
  const original = structuredClone(words);
  await withFixture(async f => {
    const request = envelope("ai/edit", { words, jobId: "client-edit-job" });
    let response = await f.request(request);
    assert.equal(response.status, 200);
    const plan = await response.json();
    assert.deepEqual(plan, { cuts: [] });
    assert.equal(f.modelCalls.length, 2, "A clean source still receives selection and independent review");
    assert.ok(f.modelCalls.every(call => call.body.temperature === 0));
    assert.ok(f.modelCalls[0].body.messages[0].content.includes("You are EditAI's editor"));
    assert.ok(f.modelCalls[1].body.messages[0].content.includes("proposed selection is a draft"));
    response = await f.request(envelope("ai/edit-job/client-edit-job", {}));
    assert.deepEqual(await response.json(), { state: "complete", result: plan });
    response = await f.request(request);
    assert.deepEqual(await response.json(), plan);
    assert.equal(f.modelCalls.length, 2, "Polling and completed retries must not repeat paid inference");
    for (const key of [bob, secondAlice]) {
      response = await f.request(envelope("ai/edit-job/client-edit-job", {}), key);
      assert.deepEqual(await response.json(), { state: "missing" });
    }
    assert.equal(f.modelCalls.length, 2);
    const owner = await hash("publik:account:alice");
    const job = await nativeJob(await hash("native-ai:" + alice), "client-edit-job");
    const final = f.store.database.prepare("SELECT job,state FROM edit_checkpoints WHERE owner=? AND step='final'").get(owner);
    assert.deepEqual({ ...final }, { job, state: "complete" });
    assert.deepEqual(words, original);
    noPrivateDetails(plan, f.modelCalls);
  }, () => ({ keeps: [{ firstWord: words[0].id, lastWord: words.at(-1).id }] }));
});

test("integrated AI API relays 402 provider messages and its official top-up URL without internal details", async () => {
  for (const [topup, allowed] of [["https://publikhq.com/wallet/add", true], ["https://attacker.test/pay", false]]) {
    await withFixture(async f => {
      const response = await f.request(envelope("ai/summary", { words }));
      assert.equal(response.status, 402);
      const body = await response.json();
      assert.deepEqual(body, { error: "Please add credit.", ...(allowed ? { url: topup } : {}) });
      assert.equal(f.modelCalls.length, 1, "Payment errors must not trigger model retries");
      noPrivateDetails(body, f.modelCalls);
    }, () => Response.json({ error: { message: "Please add credit.", top_up_url: topup } }, { status: 402 }));
  }
});

test("integrated AI API uses personal keys transiently with a fixed provider and isolates deletion by verified owner", async () => {
  const personal = { provider: "openai", key: "fixture-personal-secret", model: "fixture-own-model" };
  await withFixture(async f => {
    let response = await f.request(envelope("ai/summary", { words }, { choice: "own_key", ownKey: personal }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), summary);
    assert.equal(f.modelCalls[0].url, "https://api.openai.com/v1/chat/completions");
    assert.equal(f.modelCalls[0].authorization, "Bearer " + personal.key);
    assert.equal(f.modelCalls[0].body.model, personal.model);
    response = await f.request(envelope("ai/edit", { words, jobId: "owner-job" }, { choice: "own_key", ownKey: personal }));
    assert.equal(response.status, 200);
    response = await f.request(envelope("ai/edit", { words, jobId: "owner-job" }), bob);
    assert.equal(response.status, 200);
    const tables = f.store.database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    for (const { name } of tables) {
      const rows = f.store.database.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all();
      assert.ok(!JSON.stringify(rows).includes(personal.key), "Personal provider keys must not persist in any private service table");
    }
    const callsBeforeDeletion = f.modelCalls.length;
    response = await f.request(envelope("ai/delete-data", {}, { choice: "own_key", consent: false }));
    assert.deepEqual(await response.json(), { ok: true });
    const aliceOwner = await hash("publik:account:alice");
    const bobOwner = await hash("publik:account:bob");
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM usage WHERE owner=?").get(aliceOwner).n, 0);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM edit_checkpoints WHERE owner=?").get(aliceOwner).n, 0);
    assert.ok(f.store.database.prepare("SELECT COUNT(*) AS n FROM usage WHERE owner=?").get(bobOwner).n > 0);
    assert.ok(f.store.database.prepare("SELECT COUNT(*) AS n FROM edit_checkpoints WHERE owner=?").get(bobOwner).n > 0);
    assert.equal(f.modelCalls.length, callsBeforeDeletion);
  }, body => body.response_format.json_schema.schema.properties.summary ? summary :
    { keeps: [{ firstWord: words[0].id, lastWord: words.at(-1).id }] });
});

test("integrated AI API refuses bad identities, routes and consent before any model request", async () => {
  await withFixture(async f => {
    assert.equal((await f.request(envelope("ai/summary", { words }), null)).status, 401);
    assert.equal((await f.request(envelope("ai/summary", { words }), "fixture-unclaimed")).status, 401);
    assert.equal((await f.request(envelope("ai/summary", { words }, { consent: false }))).status, 403);
    assert.equal((await f.request(envelope("ai/summary", { words }), alice, "https://attacker.test")).status, 403);
    assert.equal((await f.request(envelope("ai/unknown", { words }))).status, 400);
    assert.equal((await f.request(envelope("ai/summary", { words }, { owner: "forged-owner" }))).status, 400);
    assert.equal(f.modelCalls.length, 0);
  });
});

test("account deletion fences an in-flight edit, prevents another model pass and allows a fresh generation", async () => {
  let signalStarted, releaseFirst;
  const started = new Promise(resolve => { signalStarted = resolve; });
  await withFixture(async f => {
    const pending = f.request(envelope("ai/edit", { words, jobId: "deletion-race-job" }));
    await started;
    const deleted = await f.request(envelope("ai/delete-data", {}, { consent: false }));
    assert.equal(deleted.status, 200);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM edit_checkpoints").get().n, 0);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM usage").get().n, 0);
    releaseFirst();
    const stale = await pending;
    assert.equal(stale.status, 409);
    assert.equal(f.modelCalls.length, 1, "Deletion must stop the stale request before its next model pass");
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM edit_checkpoints").get().n, 0);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM usage").get().n, 0);
    const owner = await hash("publik:account:alice");
    assert.equal(f.store.database.prepare("SELECT generation FROM ai_owner_epochs WHERE owner=?").get(owner).generation, 1);
    const fresh = await f.request(envelope("ai/edit", { words, jobId: "deletion-race-job" }));
    assert.equal(fresh.status, 200);
    assert.deepEqual(await fresh.json(), { cuts: [] });
    assert.equal(f.modelCalls.length, 3, "A newly authorized generation can perform its selection and review");
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM usage").get().n, 2);
    const poll = await f.request(envelope("ai/edit-job/deletion-race-job", {}));
    assert.deepEqual(await poll.json(), { state: "complete", result: { cuts: [] } });
  }, async (_, call) => {
    if (call === 1) {
      signalStarted();
      await new Promise(resolve => { releaseFirst = resolve; });
    }
    return { keeps: [{ firstWord: words[0].id, lastWord: words.at(-1).id }] };
  });
});

test("generation predicates atomically reject a write when deletion lands after its preflight check", async () => {
  await withFixture(async f => {
    const owner = await hash("publik:account:alice");
    const epoch = await ownerGeneration(f.store, owner);
    let intercepted = false;
    const racedDatabase = {
      prepare(sql) {
        const statement = f.store.prepare(sql);
        if (/^INSERT INTO usage\(/.test(sql)) {
          return { bind(...values) {
            const bound = statement.bind(...values);
            return { async run() {
              intercepted = true;
              // Interleave deletion exactly between the wrapper's preflight and
              // the SQLite INSERT. Only its SQL predicate can stop this race.
              await deleteAiOwner(f.store, owner);
              return bound.run();
            } };
          } };
        }
        return statement;
      },
    };
    const guarded = generationDatabase(racedDatabase, owner, epoch);
    await assert.rejects(guarded.prepare("INSERT INTO usage(id,owner,kind,model,created_at,charge) VALUES(?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), owner, "chat", "fixture-model", Date.now(), 0).run(),
    error => error.status === 409);
    assert.equal(intercepted, true);
    assert.equal(f.store.database.prepare("SELECT COUNT(*) AS n FROM usage").get().n, 0);
    assert.equal(f.store.database.prepare("SELECT generation FROM ai_owner_epochs WHERE owner=?").get(owner).generation, epoch + 1);
  });
});

test("integrated AI API rejects a model response that quotes its actual internal instructions", async () => {
  const chat = chatFixture();
  await withFixture(async f => {
    const response = await f.request(envelope("ai/chat", chat));
    assert.equal(response.status, 502);
    const reply = await response.json();
    assert.deepEqual(Object.keys(reply), ["error"]);
    assert.equal(f.modelCalls.length, 1, "A private instruction echo must stop rather than retry or leak");
    noPrivateDetails(reply, f.modelCalls);
    assert.ok(!reply.error.includes("precise video editing assistant"));
  }, body => ({
    message: body.messages[0].content.split(/\s+/).slice(0, 60).join(" "),
    generateCaptions: false, captionFormat: null, operations: [], captionPhrases: [], referenceLayouts: [],
  }));
});


const shortRestart = ["We", "should", "we", "should", "leave", "now."].map((text,i)=>({id:"finish-"+i,clip:0,start:i*.3,end:i*.3+.2,text}));
const finishReply = {cuts:[{firstWord:"finish-0",lastWord:"finish-1",replacementFirstWord:"finish-2",replacementLastWord:"finish-5",kind:"falseStart",reason:"Abandoned repeated launch",confidence:.97}]};
test("conditional finish review uses a real 1800-token cap without changing full-pass budgets", async()=>{
 await withFixture(async f=>{
  const response=await f.request(envelope("ai/edit",{words:shortRestart}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),finishReply);
  assert.equal(f.modelCalls.length,3);
  assert.ok(f.modelCalls[0].body.max_tokens>=8192);
  assert.ok(f.modelCalls[1].body.max_tokens>=8192);
  assert.equal(f.modelCalls[2].body.max_tokens,1800);
  assert.equal(f.modelCalls[2].body.model,"publik-fast");
  assert.ok(f.modelCalls.every(call => call.body.temperature === 0), "The bounded final review uses the same sampling policy");
 },(_body,count)=>count<3?{keeps:[{firstWord:"finish-0",lastWord:"finish-5"}]}:finishReply);
});
test("optional finish review has a real deadline and never starts a larger recovery call", async()=>{
 const original=AbortSignal.timeout;const seen=[];
 AbortSignal.timeout=function(ms){seen.push(ms);return original.call(AbortSignal,ms===20000?10:ms);};
 try {
  await withFixture(async f=>{
   const response=await f.request(envelope("ai/edit",{words:shortRestart}));
   assert.equal(response.status,504);
   assert.equal(f.modelCalls.length,3);
   assert.ok(seen.includes(20000));
  },async(_body,count,_url,signal)=>{
   if(count<3)return{keeps:[{firstWord:"finish-0",lastWord:"finish-5"}]};
   return await new Promise((resolve,reject)=>{signal.addEventListener("abort",()=>reject(signal.reason),{once:true});});
  });
 } finally {AbortSignal.timeout=original;}
});
