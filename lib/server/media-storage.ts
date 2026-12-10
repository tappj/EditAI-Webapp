import { ownerGeneration } from "../ai/lifecycle";
import {
  ACCOUNT_MEDIA_BYTES, ACCOUNT_STORAGE_ERROR, MEDIA_FILE_BYTES,
  SINGLE_UPLOAD_BYTES, UPLOAD_PART_BYTES, FILE_STORAGE_ERROR,
} from "../editor/storage-limits.mjs";
import { ApiError } from "./publik";
import { jsonBody } from "./security";

const idPattern = /^[a-f0-9-]{36}$/;
const maxAge = 24 * 60 * 60 * 1000;
type Upload = {
  id: string; owner: string; token: string; upload_id: string | null;
  name: string; mime: string; bytes: number; generation: number; ready: number;
};

export const assetKey = (owner: string, id: string, token?: string | null) =>
  owner + "/" + id + (token ? "." + token : "");

export function storedAsset(db: D1Database, owner: string, id: string) {
  return db.prepare(
    "SELECT a.mime,a.bytes,u.token FROM assets a LEFT JOIN asset_uploads u ON u.id=a.id AND u.owner=a.owner AND u.ready=1 WHERE a.id=? AND a.owner=?",
  ).bind(id, owner).first<{ mime: string; bytes: number; token: string | null }>();
}

async function discardUpload(bucket: R2Bucket, upload: Upload) {
  if (upload.upload_id)
    await bucket.resumeMultipartUpload(assetKey(upload.owner, upload.id, upload.token), upload.upload_id)
      .abort().catch(() => {}); // R2 may already have expired or completed it.
  await bucket.delete(assetKey(upload.owner, upload.id, upload.token));
}

async function expireUploads(db: D1Database, bucket: R2Bucket, owner: string) {
  const expired = await db.prepare(
    "DELETE FROM asset_uploads WHERE id IN (SELECT id FROM asset_uploads WHERE owner=? AND ready=0 AND expires_at<=? LIMIT 10) RETURNING *",
  ).bind(owner, Date.now()).all<Upload>();
  await Promise.all(expired.results.map((upload) => discardUpload(bucket, upload)));
}

async function reserve(db: D1Database, bucket: R2Bucket, owner: string, id: string, request: Request, bytes: number, token: string, sessionId: string) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > MEDIA_FILE_BYTES)
    throw new ApiError(413, FILE_STORAGE_ERROR);
  const mime = request.headers.get("content-type") || "application/octet-stream";
  if (mime.length > 120 || !/^(video|audio|image)\/[a-z\d.+-]+(?:;[ -~]+)?$/i.test(mime))
    throw new ApiError(400, "Unsupported media type.");
  let name: string;
  try {
    name = decodeURIComponent(request.headers.get("x-file-name") || "Media").slice(0, 200);
  } catch {
    throw new ApiError(400, "Invalid file name.");
  }
  const generation = await ownerGeneration(db, owner);
  await expireUploads(db, bucket, owner);
  const row = await db.prepare(
    `INSERT INTO asset_uploads (id,owner,token,bytes,mime,name,generation,expires_at)
     SELECT ?,?,?,?,?,?,?,?
     WHERE EXISTS (SELECT 1 FROM ai_owner_epochs WHERE owner=? AND generation=?)
       AND EXISTS (SELECT 1 FROM sessions WHERE id=? AND owner=? AND expires_at>?)
       AND NOT EXISTS (SELECT 1 FROM assets WHERE id=?)
       AND (SELECT COALESCE(SUM(bytes),0) FROM assets WHERE owner=?)
           + (SELECT COALESCE(SUM(bytes),0) FROM asset_uploads WHERE owner=? AND ready=0 AND expires_at>?)
           + ? <= ?
     ON CONFLICT(id) DO NOTHING RETURNING *`,
  ).bind(id, owner, token, bytes, mime, name, generation, Date.now() + maxAge,
    owner, generation, sessionId, owner, Date.now(), id, owner, owner, Date.now(), bytes, ACCOUNT_MEDIA_BYTES).first<Upload>();
  if (row) return row;

  const prior = await storedAsset(db, owner, id);
  if (prior?.bytes === bytes && prior.mime === mime) return null;
  const inUse = await db.prepare(
    "SELECT EXISTS(SELECT 1 FROM assets WHERE id=? UNION ALL SELECT 1 FROM asset_uploads WHERE id=?) AS present",
  ).bind(id, id).first<{ present: number }>();
  if (inUse?.present) throw new ApiError(409, "This media already has a backup or an upload in progress.");
  if (await ownerGeneration(db, owner) !== generation)
    throw new ApiError(409, "This backup was cancelled when your EditAI data was deleted.");
  throw new ApiError(413, ACCOUNT_STORAGE_ERROR);
}

async function finish(db: D1Database, bucket: R2Bucket, row: Upload, sessionId: string) {
  const current = "id=? AND owner=? AND token=? AND ready=0 AND expires_at>? AND EXISTS (SELECT 1 FROM ai_owner_epochs WHERE owner=? AND generation=?) AND EXISTS (SELECT 1 FROM sessions WHERE id=? AND owner=? AND expires_at>?)";
  const args = [row.id, row.owner, row.token, Date.now(), row.owner, row.generation, sessionId, row.owner, Date.now()] as const;
  const [, saved] = await db.batch([
    db.prepare(
      `INSERT INTO assets (id,owner,name,bytes,mime,created_at)
       SELECT id,owner,name,bytes,mime,? FROM asset_uploads WHERE ${current}
       ON CONFLICT(id) DO NOTHING`,
    ).bind(Date.now(), ...args),
    db.prepare(
      `UPDATE asset_uploads SET ready=1,upload_id=NULL WHERE ${current}
       AND EXISTS (SELECT 1 FROM assets WHERE id=? AND owner=?)`,
    ).bind(...args, row.id, row.owner),
  ]);
  if (!saved.meta.changes && (await storedAsset(db, row.owner, row.id))?.token !== row.token) {
    await bucket.delete(assetKey(row.owner, row.id, row.token));
    throw new ApiError(409, "The backup was cancelled.");
  }
}

async function cancel(db: D1Database, bucket: R2Bucket, owner: string, id: string, token: string) {
  const row = await db.prepare(
    "DELETE FROM asset_uploads WHERE id=? AND owner=? AND token=? AND ready=0 RETURNING *",
  ).bind(id, owner, token).first<Upload>();
  if (row) await discardUpload(bucket, row);
}

export async function uploadMedia(
  db: D1Database, bucket: R2Bucket, owner: string, id: string, req: Request, sessionId: string,
) {
  const query = new URL(req.url).searchParams;
  const action = query.get("upload");
  const token = query.get("token") ?? "";
  if (action && !idPattern.test(token)) throw new ApiError(400, "Invalid upload ID.");
  if ((!action && req.method === "PUT") || (action === "start" && req.method === "POST")) {
    const length = Number(req.headers.get(action ? "x-upload-size" : "content-length"));
    // Preserve the old single-request API and stay under the platform limit.
    if (!action && length > 100 * 1024 ** 2)
      throw new ApiError(413, "Update EditAI to back up larger files in parts.");
    if (action && length <= SINGLE_UPLOAD_BYTES)
      throw new ApiError(400, "Use a single request for this file.");
    if (!action && !req.body) throw new ApiError(400, "Missing media.");
    const projectId = req.headers.get("x-editai-project");
    if (projectId !== null || action === "start") {
      if (!projectId || !idPattern.test(projectId)) throw new ApiError(400, "Choose a saved edit for this backup.");
      const project = await db.prepare("SELECT document FROM projects WHERE id=? AND owner=?")
        .bind(projectId, owner).first<{ document: string }>();
      const source = project && JSON.parse(project.document).sources.find((item: { id: string }) => item.id === id);
      if (!source) throw new ApiError(404, "This media is not in the saved edit.");
      if ((action === "start" || source.bytes !== undefined) && source.bytes !== length)
        throw new ApiError(400, "The media size does not match the saved edit.");
    }
    if (action) {
      const previous = await db.prepare(
        "SELECT * FROM asset_uploads WHERE id=? AND owner=? AND token=? AND ready=0 AND expires_at>?",
      ).bind(id, owner, token, Date.now()).first<Upload>();
      if (previous?.upload_id && previous.bytes === length &&
          await ownerGeneration(db, owner) === previous.generation)
        return { token };
    }
    const row = await reserve(db, bucket, owner, id, req, length, action ? token : crypto.randomUUID(), sessionId);
    if (!row) return { ok: true, alreadySaved: true };
    const key = assetKey(owner, id, row.token);
    try {
      const httpMetadata = { contentType: row.mime };
      if (!action) {
        await bucket.put(key, req.body!, { httpMetadata });
        await finish(db, bucket, row, sessionId);
        return { ok: true };
      }
      const multipart = await bucket.createMultipartUpload(key, { httpMetadata });
      const registered = await db.prepare(
        "UPDATE asset_uploads SET upload_id=? WHERE id=? AND owner=? AND token=? AND ready=0",
      ).bind(multipart.uploadId, id, owner, row.token).run();
      if (!registered.meta.changes) {
        await multipart.abort();
        throw new ApiError(409, "The backup was cancelled.");
      }
      return { token: row.token };
    } catch (error) {
      await cancel(db, bucket, owner, id, row.token);
      throw error;
    }
  }

  if (action === "abort" && req.method === "DELETE") {
    await cancel(db, bucket, owner, id, token);
    return { ok: true };
  }
  const row = await db.prepare(
    "SELECT * FROM asset_uploads WHERE id=? AND owner=? AND token=? AND expires_at>?",
  ).bind(id, owner, token, Date.now()).first<Upload>();
  if (action === "complete" && req.method === "POST" &&
    (row?.ready || (await storedAsset(db, owner, id))?.token === token)) return { ok: true };
  if (!row?.upload_id || await ownerGeneration(db, owner) !== row.generation)
    throw new ApiError(404, "This media upload expired or was removed.");
  const key = assetKey(owner, id, token);
  const multipart = bucket.resumeMultipartUpload(key, row.upload_id);
  const count = Math.ceil(row.bytes / UPLOAD_PART_BYTES);
  if (action === "part" && req.method === "PUT") {
    const number = Number(query.get("part"));
    const bytes = Math.min(UPLOAD_PART_BYTES, row.bytes - (number - 1) * UPLOAD_PART_BYTES);
    if (!Number.isInteger(number) || number < 1 || number > count ||
        bytes !== Number(req.headers.get("content-length")) || !req.body)
      throw new ApiError(400, "Invalid media upload part.");
    return multipart.uploadPart(number, req.body);
  }
  if (action === "complete" && req.method === "POST") {
    const { parts } = await jsonBody(req, 64 * 1024);
    if (!Array.isArray(parts) || parts.length !== count ||
      parts.some((part, i) => part?.partNumber !== i + 1 ||
        typeof part.etag !== "string" || !part.etag.length || part.etag.length > 512))
      throw new ApiError(400, "The media upload parts are incomplete.");

    const completed = await multipart.complete(parts).catch(async (error) => {
      const stored = await bucket.head(key);
      if (!stored) throw error;
      return stored;
    });
    if (completed.size !== row.bytes) {
      await cancel(db, bucket, owner, id, token);
      throw new ApiError(400, "The uploaded media size did not match the original.");
    }
    await finish(db, bucket, row, sessionId);
    return { ok: true };
  }
  throw new ApiError(405, "Method not available.");
}

export async function removeMedia(db: D1Database, bucket: R2Bucket | undefined, owner: string, id: string) {
  const upload = await db.prepare(
    "DELETE FROM asset_uploads WHERE owner=? AND id=? RETURNING *",
  ).bind(owner, id).first<Upload>();
  await db.prepare("DELETE FROM assets WHERE owner=? AND id=?").bind(owner, id).run();
  if (!bucket) return;
  if (upload) await discardUpload(bucket, upload);
  else await bucket.delete(assetKey(owner, id));
  await bucket.delete(assetKey(owner, id) + ".alignment");
}
