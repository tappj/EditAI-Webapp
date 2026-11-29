import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare, Response as OutboundResponse } from "miniflare";
const userKey = "fixture-user-runtime-key";
const answer = { summary: "A greeting.", hook: "Starts with hello.", highlights: ["00:00 Hello"] };
const output = await build({
  stdin: {
    contents: 'import {createApi} from "./lib/server/api.ts"; export default {fetch(request, env) {return createApi(env)(request);}};',
    resolveDir: process.cwd(), sourcefile: "integrated-ai-runtime-fixture.ts",
  },
  bundle: true, write: false, platform: "browser", format: "esm", target: "es2022", logLevel: "silent",
});
async function runtime(onModel) {
  const requests = [];
  const mf = new Miniflare({
    modules: true, script: output.outputFiles[0].text,
    compatibilityDate: "2026-05-15", d1Databases: ["DB"],
    outboundService: async request => {
      const call = { url: request.url, headers: new Headers(request.headers) };
      requests.push(call);
      assert.equal(call.headers.get("authorization"), "Bearer " + userKey);
      assert.equal(call.headers.get("OAI-Sites-Authorization"), null);
      if (request.url === "https://publikhq.com/api/v1/wallet")
        return new OutboundResponse(JSON.stringify({ claim_state: "claimed", key_id: "runtime-fixture", account: { id: "runtime-fixture" } }));
      assert.equal(request.url, "https://publikhq.com/api/v1/chat/completions");
      call.body = await request.json();
      return onModel(call);
    },
  });
  const db = await mf.getD1Database("DB");
  for (const file of (await readdir("drizzle")).filter(f => f.endsWith(".sql")).sort()) {
    const sql = (await readFile("drizzle/" + file, "utf8")).replace(/--[^\n]*/g, "");
    for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean))
      await db.prepare(statement).run();
  }
  return { mf, db, requests, request: () => mf.dispatchFetch("https://editai-runtime.test/api/desktop-ai/execute", {
    method: "POST", headers: { origin: "https://editai-runtime.test", authorization: "Bearer " + userKey, "content-type": "application/json" },
    body: JSON.stringify({ path: "ai/summary", request: { words: [{id:"original-word",clip:0,start:0,end:1,text:"Hello"}] }, choice: "publik", consent: true }),
  }) };
}
test("real Workerd and D1 execute checked-in AI directly against the provider", async () => {
  const f = await runtime(call => {
    assert.equal(call.body.model, "publik-balanced");
    assert.ok(call.body.messages[0].content.includes("Summarize this video"));
    return new OutboundResponse(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  });
  try {
    const response = await f.request();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), answer);
    assert.deepEqual(f.requests.map(r => r.url), ["https://publikhq.com/api/v1/wallet", "https://publikhq.com/api/v1/chat/completions"]);
    assert.equal((await f.db.prepare("SELECT COUNT(*) AS n FROM usage").first()).n, 1);
  } finally { await f.mf.dispose(); }
});
test("real Worker provider requests reject redirects without forwarding user credentials", async () => {
  let status = 302;
  const f = await runtime(() => new OutboundResponse("Redirect fixture", {status, headers:{location:"https://fixture-untrusted.test/collect"}}));
  try {
    for (status of [301, 302, 303, 307, 308]) {
      const before = f.requests.length;
      const response = await f.request();
      assert.equal(response.status, 502);
      assert.ok(!(await response.text()).includes(userKey));
      assert.equal(f.requests.length, before + 2);
      assert.ok(f.requests.every(r => r.url.startsWith("https://publikhq.com/api/v1/")));
    }
  } finally { await f.mf.dispose(); }
});
