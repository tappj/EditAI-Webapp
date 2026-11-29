import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadMigrations } from "../migrations.mjs";
import { LocalStore } from "../local-store.mjs";

test("desktop startup includes AI and account schemas on fresh and repeated launches", async () => {
  const directory = await mkdtemp(join(tmpdir(), "editai-startup-schema-"));
  const migrations = await loadMigrations("drizzle");
  try {
    for (let launch = 0; launch < 2; launch++) {
      const store = new LocalStore(directory, migrations);
      try {
        store.database.prepare("INSERT OR IGNORE INTO ai_owner_epochs(owner,generation) VALUES (?,0)").run("fixture-owner");
        store.database.prepare("INSERT OR IGNORE INTO edit_checkpoints VALUES (?,?,?,?,?,?,?)")
          .run("fixture-owner", "fixture-job", "final", "fixture-input", "complete", '{"cuts":[]}', 1);
        assert.equal(store.database.prepare("SELECT generation FROM ai_owner_epochs WHERE owner=?").get("fixture-owner").generation, 0);
        assert.equal(store.database.prepare("SELECT result FROM edit_checkpoints WHERE owner=?").get("fixture-owner").result, '{"cuts":[]}');
        assert.equal(store.database.prepare("SELECT COUNT(*) AS n FROM account_preferences").get().n, 0);
      } finally { store.database.close(); }
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
