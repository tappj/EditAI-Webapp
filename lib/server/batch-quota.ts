import { ownerGeneration } from "../ai/lifecycle.ts";
import { ApiError } from "./publik.ts";
import { decrypt, encrypt, hash, limit } from "./security.ts";

const idPattern = /^[a-f0-9-]{36}$/;
const projectsPerHour = 30;

export function batchAdmissionPrefix(owner: string) {
  return "batch-admission:" + owner + ":";
}

async function reserveBatchProjects(
  db: D1Database, owner: string, generation: number, run: string, fingerprint: string, count: number,
) {
  const hour = Math.floor(Date.now() / 3600000);
  const expiresAt = (hour + 1) * 3600;
  const journalExpiry = expiresAt + 30 * 86400;
  const accountPrefix = batchAdmissionPrefix(owner);
  const runPrefix = accountPrefix + run + ":";
  const key = runPrefix + fingerprint;
  // One indexed INSERT reserves all projects atomically. The same manifest
  // remains replayable after a lost response or an hourly reset.
  const reserved = await db.prepare(
    `INSERT INTO limits (id,count,expires_at)
     SELECT ?,?,?
     WHERE EXISTS (SELECT 1 FROM ai_owner_epochs WHERE owner=? AND generation=?)
       AND NOT EXISTS (SELECT 1 FROM limits WHERE id>=? AND id<?)
       AND (SELECT COALESCE(SUM(count),0) FROM limits
            WHERE id>=? AND id<? AND expires_at=?) + ? <= ?
     ON CONFLICT(id) DO NOTHING
     RETURNING id`,
  ).bind(key, count, journalExpiry, owner, generation,
    runPrefix, runPrefix + "~", accountPrefix, accountPrefix + "~", journalExpiry, count, projectsPerHour).first();
  if (reserved) return;
  const prior = await db.prepare("SELECT id FROM limits WHERE id>=? AND id<?")
    .bind(runPrefix, runPrefix + "~").first<{ id: string }>();
  if (prior?.id === key) return;
  if (prior) throw new ApiError(409, "This batch already has a saved selection.");
  if (await ownerGeneration(db, owner) !== generation)
    throw new ApiError(409, "This batch was cancelled when your EditAI data was deleted.");
  throw Object.assign(new ApiError(429,
    "EditAI allows up to 30 batch projects per hour. Choose a smaller batch or try again next hour. Your projects were kept.",
  ), { retryAt: expiresAt * 1000 });
}

type BatchItem = {
  project: string;
  job: string;
  sources: string[];
};

type BatchGrant = BatchItem & {
  kind: "editai-batch";
  owner: string;
  generation: number;
  transcribe: boolean;
  autoCut: boolean;
};

export function isBatchRoute(path: string, method: string) {
  if (/^assets\/[^/]+$/.test(path))
    return ["PUT", "POST", "DELETE"].includes(method);
  if (method === "POST")
    return /^(projects|ai\/(audio-upload|transcription-job|speech-reset|transcribe|edit))$/.test(path);
  if (method === "PUT")
    return path === "ai/audio-put";
  return method === "GET" && /^ai\/(speech-source|transcription-job|edit-job)\/[^/]+$/.test(path);
}

export async function issueBatchGrants(
  db: D1Database,
  owner: string,
  secret: string,
  body: unknown,
) {
  const { items, autoCut, addCaptions, runId } = (body ?? {}) as {
    items?: BatchItem[];
    autoCut?: boolean;
    addCaptions?: boolean;
    runId?: string;
  };
  if (
    typeof autoCut !== "boolean" ||
    typeof addCaptions !== "boolean" ||
    (runId !== undefined && (typeof runId !== "string" || !idPattern.test(runId))) ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 10 ||
    items.some((item) =>
      !item ||
      typeof item.project !== "string" || !idPattern.test(item.project) ||
      typeof item.job !== "string" || !idPattern.test(item.job) ||
      !Array.isArray(item.sources) || !item.sources.length || item.sources.length > 50 ||
      item.sources.some((source) => typeof source !== "string" || !idPattern.test(source))
    ) ||
    new Set(items.map((item) => item.project)).size !== items.length ||
    new Set(items.map((item) => item.job)).size !== items.length ||
    new Set(items.flatMap((item) => item.sources)).size !==
      items.reduce((count, item) => count + item.sources.length, 0)
  )
    throw new ApiError(400, "Choose up to 10 valid projects for a batch.");

  const generation = await ownerGeneration(db, owner);
  const grants = await Promise.all(items.map(({ project, job, sources }) =>
    encrypt(JSON.stringify({
      kind: "editai-batch", owner, generation, project, job, sources,
      transcribe: autoCut || addCaptions, autoCut,
    } satisfies BatchGrant), secret),
  ));
  const fingerprint = await hash(JSON.stringify([
    generation, autoCut, addCaptions, items.map(({ project, job, sources }) => [project, job, sources]),
  ]));
  await reserveBatchProjects(db, owner, generation, runId ?? crypto.randomUUID(), fingerprint, items.length);
  return { grants };
}

export async function readBatchGrant(
  db: D1Database, owner: string, secret: string, ticket: string,
): Promise<BatchGrant> {
  let grant: BatchGrant;
  try {
    if (ticket.length > 4000) throw new Error("Invalid batch grant");
    grant = JSON.parse(await decrypt(ticket, secret));
  } catch {
    throw new ApiError(403, "This batch permission is invalid.");
  }
  if (grant?.kind !== "editai-batch" || grant.owner !== owner ||
      grant.generation !== await ownerGeneration(db, owner))
    throw new ApiError(403, "This batch permission is no longer available.");
  return grant;
}

export const requireBatchScope = (allowed: boolean) => {
  if (!allowed) throw new ApiError(403, "This request is outside the saved batch project.");
};

type Bucket = "upload" | "audio-upload" | "transcription" |
  "speech-recognition" | "speech-refinement" | "ai-generation";

// A 50-clip import can require a job per clip and many speech sections.
export const speechRequestLimits = {
  "audio-upload": 120,
  transcription: 120,
  "speech-recognition": 1200,
  "speech-refinement": 350,
} as const;
const speechLimitMessage = "EditAI’s speech-processing limit was reached. Your work is saved.";
// Keep room for transfer retries and word-timing recovery across long sources.
const batchLimits: Record<Bucket, number> = {
  upload: 120,
  "audio-upload": 100,
  transcription: 60,
  "speech-recognition": 1200,
  "speech-refinement": 350,
  "ai-generation": 30,
};

export function limitFeature(
  db: D1Database, owner: string, bucket: Bucket, regularMax: number, batch?: BatchGrant,
) {
  return batch
    ? limit(db, "batch:" + bucket + ":" + owner, batchLimits[bucket], 3600,
      "EditAI’s batch request limit was reached. Your work is saved.")
    : limit(db, bucket + ":" + owner, regularMax, 3600,
      bucket in speechRequestLimits ? speechLimitMessage : undefined);
}
