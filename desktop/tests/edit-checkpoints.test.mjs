import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { LocalStore } from "../local-store.mjs";
test("AI migration adopts existing completed checkpoints without deleting saved results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "editai-checkpoint-migration-"));
  const store = new LocalStore(dir, []);
  try {
    store.database.exec("CREATE TABLE edit_checkpoints (owner TEXT NOT NULL, job TEXT NOT NULL, step TEXT NOT NULL, input TEXT NOT NULL, state TEXT NOT NULL, result TEXT, updated INTEGER NOT NULL, PRIMARY KEY(owner,job,step))");
    const saved = JSON.stringify({ cuts: [] });
    store.database.prepare("INSERT INTO edit_checkpoints VALUES (?,?,?,?,?,?,?)")
      .run("alice", "saved-job", "final", "transcript", "complete", saved, 1);
    store.database.exec(await readFile("drizzle/0004_ai_execution.sql", "utf8"));
    assert.equal(store.database.prepare("SELECT result FROM edit_checkpoints WHERE owner=? AND job=?")
      .get("alice", "saved-job").result, saved);
    assert.equal(store.database.prepare("SELECT COUNT(*) AS n FROM ai_owner_epochs").get().n, 0);
  } finally {
    store.database.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test("editing checkpoints isolate owners, poll without inference, and reuse completed stages on explicit retry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "editai-checkpoint-"));
  const path = join(dir, "checkpoints.mjs");
  await build({
    entryPoints: ["lib/server/edit-checkpoints.ts"],
    outfile: path,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const { editCheckpoint, editJobStatus } = await import(
    pathToFileURL(path).href
  );
  const store = new LocalStore(join(dir, "data"), [await readFile("drizzle/0004_ai_execution.sql", "utf8")]);
  try {
    let calls = 0,
      release;
    const pending = editCheckpoint(
      store,
      "alice",
      "task",
      "final",
      "input",
      () =>
        new Promise((r) => {
          calls++;
          release = r;
        }),
    );
    while (!release) await new Promise((r) => setImmediate(r));
    assert.equal(
      (await editJobStatus(store, "alice", "task")).state,
      "running",
    );
    assert.equal((await editJobStatus(store, "bob", "task")).state, "missing");
    await assert.rejects(
      editCheckpoint(store, "alice", "task", "final", "input", async () => {
        calls++;
      }),
      /still running/,
    );
    release({ cuts: [] });
    await pending;
    assert.equal(calls, 1);
    assert.deepEqual((await editJobStatus(store, "alice", "task")).result, {
      cuts: [],
    });
    assert.deepEqual(
      await editCheckpoint(
        store,
        "alice",
        "task",
        "final",
        "input",
        async () => {
          calls++;
        },
      ),
      { cuts: [] },
    );
    await assert.rejects(
      editCheckpoint(
        store,
        "alice",
        "task",
        "final",
        "different",
        async () => {},
      ),
      /different transcript/,
    );
    let stageCalls = 0;
    const run = () =>
      editCheckpoint(
        store,
        "alice",
        "recover",
        "0",
        "step-input",
        async () => {
          stageCalls++;
          return 42;
        },
        true,
      );
    await assert.rejects(
      editCheckpoint(store, "alice", "recover", "final", "input", async () => {
        await run();
        throw Error("timeout");
      }),
    );
    await assert.rejects(
      editCheckpoint(store, "alice", "recover", "final", "input", run),
      /retry explicitly/,
    );
    assert.equal(
      await editCheckpoint(
        store,
        "alice",
        "recover",
        "final",
        "input",
        run,
        true,
      ),
      42,
    );
    assert.equal(stageCalls, 1);
  } finally {
    store.database.close();
    await rm(dir, { recursive: true, force: true });
  }
});
