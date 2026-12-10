import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { loadMigrations } from "../migrations.mjs";
import { ACCOUNT_MEDIA_BYTES, MEDIA_FILE_BYTES, SINGLE_UPLOAD_BYTES, UPLOAD_PART_BYTES } from "../../lib/editor/storage-limits.mjs";

test("private multipart media respects ownership, quotas, exact length, and deletion", async () => {
  const entry = await build({
    stdin: {
      contents: `
        import { assetKey, uploadMedia, storedAsset, removeMedia } from "./lib/server/media-storage";
        export default { async fetch(request, { DB, BUCKET }) {
          const id = new URL(request.url).pathname.slice(1);
          const owner = request.headers.get("x-test-owner");
          try {
            if (!new URL(request.url).searchParams.has("upload")) {
              if (request.method === "DELETE") {
                await removeMedia(DB, BUCKET, owner, id);
                return Response.json({ ok: true });
              }
              if (request.method === "GET") {
                const asset = await storedAsset(DB, owner, id);
                if (!asset) return new Response(null, {status: 404});
                const object = await BUCKET.get(assetKey(owner, id, asset.token), {
                  range: { offset: asset.bytes - 1, length: 1 },
                });
                return new Response(object?.body);
              }
            }
            return Response.json(await uploadMedia(DB, BUCKET, owner, id, request, "session-" + owner));
          } catch (e) { return Response.json({ error: e.message }, { status: e.status || 500 }); }
        }};
      `,
      resolveDir: process.cwd(),
    },
    bundle: true, platform: "neutral", format: "esm", write: false,
  });
  const mf = new Miniflare({
    modules: true, script: entry.outputFiles[0].text, d1Databases: ["DB"], r2Buckets: ["BUCKET"],
  });
  try {
    const db = await mf.getD1Database("DB");
    for (const migration of await loadMigrations("drizzle"))
      for (const sql of migration.split("--> statement-breakpoint"))
        if (sql.trim()) await db.prepare(sql.trim()).run();
    for (const owner of ["owner", "other"])
      await db.prepare("INSERT INTO sessions (id,install_id,owner,created_at,expires_at) VALUES (?,?,?,?,?)")
        .bind("session-" + owner, "fixture", owner, Date.now(), Date.now() + 60000).run();
    const id = crypto.randomUUID(), project = crypto.randomUUID(), token = crypto.randomUUID();
    const bytes = SINGLE_UPLOAD_BYTES + 1;
    await db.prepare("INSERT INTO projects (id,owner,title,document,updated_at) VALUES (?,?,?,?,0)")
      .bind(project, "owner", "Multipart fixture", JSON.stringify({ sources: [{ id, bytes }] })).run();

    const send = (path, method, body, headers = {}, owner = "owner") => mf.dispatchFetch(
      "https://fixture.local/" + id + path, {
        method, body,
        headers: { "x-test-owner": owner, ...headers },
      },
    );
    const action = (name) => "?upload=" + name + "&token=" + token;
    const description = {
      "content-type": "video/mp4", "x-editai-project": project, "x-upload-size": String(bytes),
    };
    const started = await send(action("start"), "POST", undefined, description);
    assert.equal(started.status, 200, await started.clone().text());
    assert.equal((await started.json()).token, token);
    const repeated = await send(action("start"), "POST", undefined, description);
    assert.equal((await repeated.json()).token, token);
    assert.equal((await send("", "GET")).status, 404);
    assert.equal((await send(action("part") + "&part=1", "PUT", "x", { "content-length": "1" })).status, 400);
    assert.equal((await send(action("part") + "&part=1", "PUT", "x", { "content-length": "1" }, "other")).status, 404);

    const parts = [];
    for (let n = 1; n <= Math.ceil(bytes / UPLOAD_PART_BYTES); n++) {
      const part = new Uint8Array(Math.min(UPLOAD_PART_BYTES, bytes - (n - 1) * UPLOAD_PART_BYTES)).fill(65 + n);
      const response = await send(action("part") + "&part=" + n, "PUT", part, { "content-length": String(part.length) });
      assert.equal(response.status, 200, await response.clone().text());
      parts.push(await response.json());
    }
    const complete = () => send(action("complete"), "POST", JSON.stringify({ parts }), { "content-type": "application/json" });
    const completed = await complete();
    assert.equal(completed.status, 200, await completed.text());
    assert.equal((await complete()).status, 200);
    assert.equal(await (await send("", "GET")).text(), "E");
    assert.equal((await send("", "GET", undefined, {}, "other")).status, 404);
    assert.equal((await send("", "DELETE")).status, 200);
    assert.equal((await send("", "GET")).status, 404);

    for (const size of [MEDIA_FILE_BYTES + 1, bytes]) {
      await db.prepare("UPDATE projects SET document=? WHERE id=?")
        .bind(JSON.stringify({ sources: [{ id, bytes: size }] }), project).run();
      if (size === bytes) await db.prepare("INSERT INTO assets VALUES (?,?,?,?,?,0)")
        .bind(crypto.randomUUID(), "owner", "quota fixture", ACCOUNT_MEDIA_BYTES, "video/mp4").run();
      const rejected = await send(action("start"), "POST", undefined, { ...description, "x-upload-size": String(size) });
      assert.equal(rejected.status, 413);
      assert.match((await rejected.json()).error, size === bytes ? /500 GB/ : /3 GB/);
    }
  } finally {
    await mf.dispose();
  }
});
