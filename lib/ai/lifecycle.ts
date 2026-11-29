import { ApiError } from "../server/publik.ts";

const activeOwners = new WeakMap<object, () => Promise<void>>();
const staleRequest = () => new ApiError(409,
  "This AI request was cancelled when your EditAI data was deleted. Your project is saved.");

/** Begin a generation after verifying the owner. Tables are migration-owned. */
export async function ownerGeneration(db: D1Database, owner: string) {
  await db.prepare("INSERT OR IGNORE INTO ai_owner_epochs(owner,generation) VALUES (?,0)")
    .bind(owner).run();
  const row = await db.prepare("SELECT generation FROM ai_owner_epochs WHERE owner=?")
    .bind(owner).first<{generation: number}>();
  if (!row || !Number.isSafeInteger(row.generation))
    throw new ApiError(503, "AI storage is temporarily unavailable.");
  return row.generation;
}

/** Epoch change and cleanup commit atomically; a new epoch cannot be wiped. */
export async function deleteAiOwner(db: D1Database, owner: string) {
  await db.batch([
    db.prepare("INSERT INTO ai_owner_epochs(owner,generation) VALUES (?,1) ON CONFLICT(owner) DO UPDATE SET generation=generation+1")
      .bind(owner),
    db.prepare("DELETE FROM edit_checkpoints WHERE owner=?").bind(owner),
    db.prepare("DELETE FROM usage WHERE owner=?").bind(owner),
  ]);
}

/** Checks before model calls prevent a stale request from starting a later pass. */
export async function assertAiOwner(db: D1Database) {
  const check = activeOwners.get(db);
  if (!check) throw new ApiError(503, "AI request authorization is unavailable.");
  await check();
}

/**
 * Every private AI-state write includes its generation in the SAME SQL statement.
 * A preflight check alone would race with deletion between its read and write.
 * The restricted adapter fails closed if orchestration introduces another query.
 */
export function generationDatabase(db: D1Database, owner: string, generation: number): D1Database {
  const assertActive = async () => {
    const row = await db.prepare("SELECT generation FROM ai_owner_epochs WHERE owner=?")
      .bind(owner).first<{generation: number}>();
    if (row?.generation !== generation) throw staleRequest();
  };
  const predicate = "EXISTS (SELECT 1 FROM ai_owner_epochs WHERE owner=? AND generation=?)";
  const wrapped = {
    prepare(source: string) {
      const sql = source.trim().replace(/\s+/g, " ");
      const insertion = sql.match(/^(INSERT(?: OR IGNORE)? INTO (?:usage|edit_checkpoints)\s*\([^)]*\))\s*VALUES\s*\(([^)]*)\)$/i);
      let guarded: string;
      if (insertion) guarded = `${insertion[1]} SELECT ${insertion[2]} WHERE ${predicate}`;
      else if (/^(?:SELECT .+ FROM|UPDATE|DELETE FROM) (?:edit_checkpoints|usage)\b/i.test(sql) && /\bWHERE\b/i.test(sql))
        guarded = `${sql} AND ${predicate}`;
      else throw new ApiError(503, "AI storage query is not supported.");
      const statement = (values: unknown[] = []) => {
        const bound = () => db.prepare(guarded).bind(...values, owner, generation);
        return {
          bind(...bindings: unknown[]) { return statement(bindings); },
          async run() {
            await assertActive();
            const result = await bound().run();
            await assertActive();
            return result;
          },
          async first(column?: string) {
            await assertActive();
            const result = column === undefined ? await bound().first() : await bound().first(column);
            await assertActive();
            return result;
          },
          async all() {
            await assertActive();
            const result = await bound().all();
            await assertActive();
            return result;
          },
        };
      };
      return statement();
    },
  } as unknown as D1Database;
  activeOwners.set(wrapped, assertActive);
  return wrapped;
}
