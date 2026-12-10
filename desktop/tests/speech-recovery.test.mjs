import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { LocalStore, LocalBucket } from "../local-store.mjs";

test("Publik speech recovery, ten-project batch quota isolation, and account deletion", async (t) => {
  // Keep hourly quota seeds and all requests in the same window, even when CI starts on the hour.
  t.mock.timers.enable({ apis: ["Date"], now: new Date(Date.UTC(2026, 11, 10, 12, 30)) });
  const dir = await mkdtemp(join(tmpdir(), "editai-alignment-"));
  const module = join(dir, "api.mjs");
  await build({
    stdin: {
      contents:
        'export {createApi} from "./lib/server/api.ts"; export * from "./lib/server/security.ts"; export * as provider from "./lib/server/publik.ts";',
      resolveDir: process.cwd(),
    },
    outfile: module,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const { createApi, encrypt, hash, provider } = await import(
    pathToFileURL(module).href
  );
  const migrations = await Promise.all(
    (await readdir("drizzle"))
      .filter((n) => n.endsWith(".sql"))
      .sort()
      .map((n) => readFile(resolve("drizzle", n), "utf8")),
  );
  const store = new LocalStore(join(dir, "db"), migrations),
    bucket = new LocalBucket(join(dir, "bucket"));
  const token = crypto.randomUUID(),
    sid = await hash(token),
    secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
      "base64",
    ),
    source = crypto.randomUUID(),
    job = "trx_fixture_existing";
  store.database
    .prepare(
      "INSERT INTO sessions (id,install_id,credential,choice,created_at,expires_at,consent,telemetry) VALUES (?,?,?,?,?,?,1,0)",
    )
    .run(
      sid,
      crypto.randomUUID(),
      await encrypt("fixture-only-publik-key", secret),
      "publik",
      Date.now(),
      Date.now() + 60000,
    );
  const api = createApi(
    { DB: store, BUCKET: bucket, SESSION_ENCRYPTION_KEY: secret },
    {
      ...provider,
      ensureSignedIn: async () => ({
        wallet: {
          claim_state: "claimed",
          key_id: "fixture-alignment",
          plan: { kind: "plan" },
          used_percent: 0,
        },
      }),
    },
    { kind: "local", run: async () => ({ cuts: [] }) },
  );
  const request = (path, body, method = body ? "POST" : "GET", headers = {}) =>
    api(
      new Request("https://editai.test/api/" + path, {
        method,
        headers: {
          origin: "https://editai.test",
          cookie: "editai_session=" + token,
          ...headers,
        },
        body,
      }),
    );
  const originalFetch = globalThis.fetch;
  try {
    await request("session");
    const { owner } = store.database
      .prepare("SELECT owner FROM sessions WHERE id=?")
      .get(sid);
    store.database
      .prepare(
        "INSERT INTO speech_jobs (id,owner,source_id,upload_id,job_id,status,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        owner + ":" + source,
        owner,
        source,
        "upl_fixture",
        job,
        "completed",
        Date.now(),
      );
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      calls++;
      assert.equal(
        String(url),
        "https://publikhq.com/api/v1/audio/transcriptions",
      );
      assert.equal(options.body.get("model"), "whisper-1");
      assert.equal(options.body.get("response_format"), "verbose_json");
      assert.equal(options.body.get("timestamp_granularities[]"), "word");
      return Response.json({
        words: [
          { word: "Measured", start: 0.2, end: 0.6 },
          { word: "speech", start: 0.7, end: 1.2 },
        ],
        text: "Measured speech",
      });
    };
    const form = (jobID = job, offset = 0) => {
      const f = new FormData();
      f.set(
        "file",
        new Blob(["fixture non-WAV bytes"], { type: "audio/wav" }),
        "audio.wav",
      );
      f.set("alignmentJob", jobID);
      f.set("sourceId", source);
      f.set("offset", String(offset));
      f.set("length", "2");
      return f;
    };
    const denied = await request("ai/transcribe", form("trx_foreign"));
    assert.equal(denied.status, 404);
    assert.equal(calls, 0);
    const first = await request("ai/transcribe", form());
    assert.equal(first.status, 200);
    const body = await first.json();
    assert.deepEqual(body.words, [
      { text: "Measured", start: 0.2, end: 0.6 },
      { text: "speech", start: 0.7, end: 1.2 },
    ]);
    assert.equal(calls, 1);
    const second = await request("ai/transcribe", form());
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), body);
    assert.equal(calls, 1, "resume uses saved timing, no repeated inference");
    for (const offset of [15, 60, 100, 130]) {
      const resumed = await request("ai/transcribe", form(job, offset));
      assert.equal(resumed.status, 200);
    }
    assert.equal((await request("ai/transcribe", form(job, 131))).status, 400);
    assert.equal(calls, 5, "new and legacy section offsets use separate cache entries");
    const focused = (offset = 31.248, length = 2) => {
      const request = form(job, offset);
      request.set("gapRecovery", "1");
      request.set("length", String(length));
      return request;
    };
    assert.equal((await request("ai/transcribe", focused())).status, 200);
    assert.equal((await request("ai/transcribe", focused())).status, 200);
    assert.equal((await request("ai/transcribe", focused(31.248, 9))).status, 400);
    assert.equal((await request("ai/transcribe", focused(31.2489))).status, 400);
    assert.equal(calls, 6, "focused recovery is bounded and cached");
    const metered = store.database.prepare(
      "SELECT SUM(count) AS total FROM limits WHERE id LIKE 'speech-recognition:%'",
    ).get();
    const refinements = store.database.prepare(
      "SELECT SUM(count) AS total FROM limits WHERE id LIKE 'speech-refinement:%'",
    ).get();
    assert.equal(refinements.total, 1);
    assert.equal(metered.total + refinements.total, calls, "cache hits and rejected inputs do not consume recognition allowance");
    store.database.prepare("UPDATE limits SET count=350 WHERE id LIKE 'speech-refinement:%'").run();
    const capped = await request("ai/transcribe", focused(31.247));
    assert.equal(capped.status, 429);
    assert.ok((await capped.json()).retryAt > Date.now());
    assert.equal((await request("ai/transcribe", form(job, 135))).status, 200,
      "a focused recovery cap does not block required transcription");
    assert.ok(await bucket.get(owner + "/" + source + ".alignment"));
    const expiredSource = crypto.randomUUID();
    const expiredJob = "trx_fixture_expired";
    store.database.prepare(
      "INSERT INTO speech_jobs (id,owner,source_id,upload_id,job_id,status,created_at) VALUES (?,?,?,?,?,?,?)",
    ).run(owner + ":" + expiredSource, owner, expiredSource, "upl_fixture", expiredJob, "completed", Date.now());
    globalThis.fetch = async (url, options) => {
      assert.match(String(url), new RegExp(expiredJob + "$"));
      assert.equal(options.method, "GET");
      return Response.json({ status: "completed" });
    };
    assert.equal((await request("ai/transcription-job/" + expiredJob)).status, 502);
    assert.equal((await (await request("ai/speech-source/" + expiredSource)).json()).failed, false);
    globalThis.fetch = async () => Response.json({ transcript_deleted: true });
    assert.equal((await request("ai/transcription-job/" + expiredJob)).status, 410);
    assert.equal((await (await request("ai/speech-source/" + expiredSource)).json()).failed, true);
    assert.equal((await request("ai/speech-reset", JSON.stringify({ sourceId: expiredSource }))).status, 200);
    assert.equal((await (await request("ai/speech-source/" + expiredSource)).json()).id, null);

    const words = [{ id: "0:0", clip: 0, start: 0.2, end: 0.6, text: "Measured" }];
    const seedLimit = store.database.prepare("INSERT OR REPLACE INTO limits VALUES (?,?,?)");
    const hour = Math.floor(Date.now() / 3600000);
    const regularLimits = {
      "audio-upload": 120, transcription: 120, "speech-recognition": 1200,
      "speech-refinement": 350, "ai-generation": 30, upload: 60,
    };
    for (const [name, max] of Object.entries(regularLimits))
      seedLimit.run(name + ":" + owner + ":" + hour, max, (hour + 1) * 3600);

    const batchItems = (length) => Array.from({ length }, () => ({
      project: crypto.randomUUID(), job: crypto.randomUUID(), sources: [crypto.randomUUID()],
    }));
    const startBatch = (items, runId) =>
      request("batch/start", JSON.stringify({ items, autoCut: true, addCaptions: true, runId }));
    for (let i = 0; i < 4; i++)
      assert.equal((await startBatch(batchItems(2))).status, 200, "small batches count by project");
    const items = batchItems(10);
    const runId = crypto.randomUUID();
    const start = await startBatch(items, runId);
    assert.equal(start.status, 200);
    const { grants } = await start.json();
    assert.equal(grants.length, 10);
    assert.equal((await startBatch(items, runId)).status, 200, "lost admission response reuses the reservation");
    assert.equal((await startBatch(batchItems(2), runId)).status, 409, "a replay cannot change the manifest");
    assert.equal((await startBatch(batchItems(10))).status, 200);
    const oversized = await startBatch(batchItems(3));
    assert.equal(oversized.status, 429);
    assert.ok((await oversized.json()).retryAt > Date.now());
    const lastSlots = await Promise.all([startBatch(batchItems(2)), startBatch(batchItems(2))]);
    assert.deepEqual(lastSlots.map((response) => response.status).sort(), [200, 429],
      "oversized requests reserve nothing and overlapping starts cannot overbook");
    let prepared = 0;
    globalThis.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      if (path.endsWith("/audio/uploads")) {
        prepared++;
        return Response.json({
          id: "upl_batch_" + prepared, upload_url: "https://storage.googleapis.com/test/batch",
        });
      }
      if (options.body instanceof FormData)
        return Response.json({ words });
      if (path.endsWith("/audio/transcriptions"))
        return Response.json({ id: "trx_" + JSON.parse(options.body).upload_id, status: "completed" });
      return Response.json({ status: "completed", words });
    };
    for (const [i, item] of items.entries()) {
      const batchSource = item.sources[0];
      const headers = { "x-editai-batch": grants[i], "x-editai-batch-source": batchSource };
      const upload = await request("ai/audio-upload", JSON.stringify({ bytes: 1000 }), "POST", headers);
      assert.equal(upload.status, 200);
      const { id: uploadId } = await upload.json();
      const transcriptionBody = JSON.stringify({ uploadId, sourceId: batchSource });
      const transcription = await request("ai/transcription-job", transcriptionBody, "POST", headers);
      assert.equal(transcription.status, 200);
      const { id: batchJob } = await transcription.json();
      assert.equal((await request("ai/transcription-job/" + batchJob, undefined, "GET", headers)).status, 200);
      for (const [index, offset] of [0, 30, 60, 90, 8, 38, 68, 98].entries()) {
        const audio = form(batchJob, offset);
        audio.set("sourceId", batchSource);
        if (index >= 4) audio.set("gapRecovery", "1");
        assert.equal((await request("ai/transcribe", audio, "POST", headers)).status, 200);
      }
      assert.equal((await request("ai/edit", JSON.stringify({ words, jobId: item.job }), "POST", headers)).status, 200);
    }
    for (const [name, max] of Object.entries(regularLimits))
      assert.equal(store.database.prepare("SELECT count FROM limits WHERE id=?")
        .get(name + ":" + owner + ":" + hour).count, max, name + " was untouched");
    for (const [name, count] of Object.entries({
      "audio-upload": 10, transcription: 10, "speech-recognition": 40,
      "speech-refinement": 40, "ai-generation": 10,
    }))
      assert.equal(store.database.prepare("SELECT SUM(count) AS n FROM limits WHERE id LIKE ?")
        .get("batch:" + name + ":" + owner + ":%").n, count, name + " counts batch requests");

    const header = { "x-editai-batch": grants[0], "x-editai-batch-source": items[0].sources[0] };
    const edit = JSON.stringify({ words, jobId: items[0].job });
    assert.equal((await request("assets/" + items[0].sources[0], "media", "PUT", {
      ...header, "content-type": "video/mp4", "content-length": "5",
    })).status, 200);
    assert.equal(store.database.prepare("SELECT count FROM limits WHERE id=?")
      .get("upload:" + owner + ":" + hour).count, 60);
    assert.equal((await request("ai/summary", edit, "POST", header)).status, 403);
    assert.equal((await request("ai/edit", JSON.stringify({ words, jobId: items[1].job }), "POST", header)).status, 403);
    assert.equal((await request("ai/audio-upload", JSON.stringify({ bytes: 1000 }), "POST",
      { ...header, "x-editai-batch-source": items[1].sources[0] })).status, 403);
    const exhausted = await request("ai/edit", edit);
    assert.equal(exhausted.status, 429);
    assert.ok((await exhausted.json()).retryAt > Date.now());
    seedLimit.run("batch:ai-generation:" + owner + ":" + hour, 30, (hour + 1) * 3600);
    const batchExhausted = await request("ai/edit", edit, "POST", header);
    assert.equal(batchExhausted.status, 429);
    assert.match((await batchExhausted.json()).error, /batch request limit/);
    seedLimit.run("ai-generation:" + owner + ":" + hour, 29, (hour + 1) * 3600);
    assert.equal((await request("ai/summary", edit)).status, 200);

    assert.equal((await request("account", undefined, "DELETE")).status, 200);
    assert.equal(store.database.prepare("SELECT COUNT(*) AS n FROM limits WHERE id LIKE ?")
      .get("batch-admission:" + owner + ":%").n, 0);
    assert.equal(store.database.prepare("SELECT generation FROM ai_owner_epochs WHERE owner=?").get(owner).generation, 1);
    assert.equal(store.database.prepare("SELECT COUNT(*) AS n FROM edit_checkpoints WHERE owner=?").get(owner).n, 0);
    assert.equal(
      await bucket.get(owner + "/" + source + ".alignment"),
      null,
      "also removes cache for local-only media with no cloud asset row",
    );
  } finally {
    globalThis.fetch = originalFetch;
    store.database.close();
    await rm(dir, { recursive: true, force: true });
  }
});
