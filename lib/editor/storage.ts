import {
  ACCOUNT_PROJECTS, MEDIA_FILE_BYTES, PROJECT_COUNT_ERROR, PROJECT_MEDIA_BYTES, PROJECT_STORAGE_ERROR, projectMediaBytes,
} from "./storage-limits.mjs";
import { trackSave } from "./save-activity";
import { openDB } from "idb";
import type { Project } from "./model";
import { desktop, type MediaResource } from "./desktop";
let scope = "signed-out";
export function setStorageScope(owner: string) {
  scope = owner;
}
const db = () =>
  openDB("editai-studio", 1, {
    upgrade(d) {
      d.createObjectStore("projects", { keyPath: "id" });
      d.createObjectStore("media");
      d.createObjectStore("preferences");
    },
  });
const diskThreshold = 128 * 1024 ** 2;
const chunkBytes = 4 * 1024 ** 2;
type DiskMedia = { format: "editai-media-file-v1"; name: string; type: string; size: number };
async function mediaDirectory() {
  if (!navigator.storage?.getDirectory) return null;
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle("editai-media", { create: true });
  } catch {
    return null;
  }
}
async function removeDiskMedia(value: DiskMedia | undefined) {
  if (value?.format !== "editai-media-file-v1") return;
  const directory = await mediaDirectory();
  await directory?.removeEntry(value.name).catch(() => {});
}
async function storeDiskMedia(root: string, stream: ReadableStream<Uint8Array>, size: number, type: string) {
  const directory = await mediaDirectory();
  if (!directory) return null;
  const name = crypto.randomUUID();
  try {
    const handle = await directory.getFileHandle(name, { create: true });
    if (!handle.createWritable) {
      await directory.removeEntry(name).catch(() => {});
      return null;
    }
    await stream.pipeTo(await handle.createWritable());
    const file = await handle.getFile();
    if (file.size !== size) throw Error("The original media transfer was interrupted.");
    const d = await db();
    const previous = await d.get("media", root);
    await d.put("media", { format: "editai-media-file-v1", name, type, size } satisfies DiskMedia, root);
    await removeDiskMedia(previous);
    if (previous?.format === "editai-media-chunks-v1")
      for (const key of previous.keys)
        if (typeof key === "string" && key.startsWith(root + ":chunk:"))
          await d.delete("media", key);
    return file.slice(0, size, type);
  } catch (error) {
    await directory.removeEntry(name).catch(() => {});
    throw error;
  }
}
export async function saveDownloadedMedia(id: string, response: Response) {
  const owner = scope;
  const size = Number(response.headers.get("content-length"));
  if (!desktop() && response.body && size >= diskThreshold && size <= MEDIA_FILE_BYTES) {
    const disk = await trackSave(() =>
      storeDiskMedia(owner + ":" + id, response.body!, size, response.headers.get("content-type") || ""));
    if (disk) return disk;
  }
  const file = await response.blob();
  if (owner !== scope) throw new DOMException("The active account changed.", "AbortError");
  await saveMedia(id, file);
  return file;
}

const storeMedia = async (id: string, file: Blob, mime = file.type) => {
  const native = desktop();
  if (native) {
    const retained =
      file instanceof File ? await native.importFile(id, file, mime) : null;
    if (!retained) await native.writeMedia(id, await file.arrayBuffer(), mime);
    return;
  }
  const root = scope + ":" + id;
  if (file.size >= diskThreshold && await storeDiskMedia(root, file.stream(), file.size, mime)) return;
  const d = await db();
  const previous = await d.get("media", root);
  try {
    await d.put("media", file, root);
  } catch (e: any) {
    if (e.name === "QuotaExceededError")
      throw Error(
        "This browser's storage is full. Free some space or use a smaller video.",
      );
    if (
      !["UnknownError", "DataCloneError"].includes(e.name) &&
      !/blob|file data/i.test(e.message)
    )
      throw e;
    // WebKit can decode a File yet reject persisting its Blob backing store.
    // ArrayBuffer chunks avoid that path without reading the whole file at once.
    const keys: string[] = [],
      prefix = root + ":chunk:" + crypto.randomUUID() + ":";
    try {
      for (let offset = 0; offset < file.size; offset += chunkBytes) {
        const key = prefix + keys.length;
        keys.push(key);
        await d.put(
          "media",
          await file.slice(offset, offset + chunkBytes).arrayBuffer(),
          key,
        );
      }
      await d.put(
        "media",
        {
          format: "editai-media-chunks-v1",
          type: file.type,
          size: file.size,
          keys,
        },
        root,
      );
    } catch (error) {
      for (const key of keys) await d.delete("media", key);
      throw error;
    }
  }
  await removeDiskMedia(previous);
  if (previous?.format === "editai-media-chunks-v1")
    for (const key of previous.keys)
      if (typeof key === "string" && key.startsWith(root + ":chunk:"))
        await d.delete("media", key);
};
export const saveMedia = (...args: Parameters<typeof storeMedia>) =>
  trackSave(() => storeMedia(...args));
export const loadMedia = async (
  id: string,
): Promise<MediaResource | undefined> => {
  if (desktop()) return (await desktop()!.getMedia(id)) || undefined;
  const root = scope + ":" + id,
    d = await db(),
    value = await d.get("media", root);
  if (value == null || value instanceof Blob) return value;
  if (value.format === "editai-media-file-v1") {
    const directory = await mediaDirectory();
    const handle = await directory?.getFileHandle(value.name).catch(() => null);
    const file = await handle?.getFile().catch(() => null);
    return file?.size === value.size ? file?.slice(0, file.size, value.type) : undefined;
  }
  if (
    value.format !== "editai-media-chunks-v1" ||
    !Array.isArray(value.keys) ||
    value.keys.length > Math.ceil(MEDIA_FILE_BYTES / chunkBytes)
  )
    throw Error(
      "Saved media could not be read. Restore its original file or cloud backup.",
    );
  const chunks: ArrayBuffer[] = [];
  for (const key of value.keys) {
    if (typeof key !== "string" || !key.startsWith(root + ":chunk:"))
      throw Error("Invalid saved media.");
    const bytes = await d.get("media", key);
    if (!(bytes instanceof ArrayBuffer))
      throw Error(
        "Saved media is incomplete. Restore its original file or cloud backup.",
      );
    chunks.push(bytes);
  }
  const file = new Blob(chunks, { type: value.type });
  if (file.size !== value.size)
    throw Error(
      "Saved media is incomplete. Restore its original file or cloud backup.",
    );
  return file;
};
export const saveProjects = async (projects: Project[], owner = scope) => {
  await trackSave(async () => {
    const tx = (await db()).transaction("projects", "readwrite");
    // An unsuccessful request and its transaction can both reject.
    void tx.done.catch(() => {});
    let projectCount: number | undefined;
    for (const p of projects) {
      const saved = await tx.store.get(p.id);
      if (saved?._owner !== owner) {
        projectCount ??= (await tx.store.getAll()).filter((project) => project._owner === owner).length;
        if (projectCount >= ACCOUNT_PROJECTS) {
          tx.abort();
          throw Error(PROJECT_COUNT_ERROR);
        }
        projectCount++;
      }
      const bytes = projectMediaBytes(p.document.sources);
      if (bytes > PROJECT_MEDIA_BYTES &&
        (saved?._owner !== owner || bytes > projectMediaBytes(saved.document.sources))) {
        tx.abort();
        throw Error(PROJECT_STORAGE_ERROR);
      }
      if (saved?._owner === owner && saved.firstCutTask?.status === "cancelled" &&
          p.firstCutTask && saved.firstCutTask.id === p.firstCutTask.id && p.firstCutTask.status !== "cancelled")
        continue;
      // Local badge state survives stale autosaves and restored cloud documents.
      const isNew = saved?._owner === owner ? saved.isNew ?? p.isNew : p.isNew;
      await tx.store.put({ ...p, isNew, _owner: owner });
    }
    await tx.done;
  });
};
export const saveProject = (p: Project, owner = scope) => saveProjects([p], owner);
export async function restoreProject(project: Project, owner: string) {
  await trackSave(async () => {
    const tx = (await db()).transaction("projects", "readwrite");
    void tx.done.catch(() => {});
    const local = await tx.store.get(project.id);
    // Recovery stages reference exact local source-word IDs. A cloud snapshot
    // can be newer by timestamp even when it has none of those checkpoints.
    if (!local || (
      local._owner === owner &&
      local.updatedAt < project.updatedAt &&
      !["pending", "failed"].includes(local.firstCutTask?.status ?? "")
    )) {
      await tx.store.put({
        ...project,
        isNew: local?.isNew,
        firstCutTask: local?.firstCutTask,
        _owner: owner,
      });
    }
    await tx.done;
  });
}
export async function dismissProjectNewBadge(id: string, owner = scope) {
  await trackSave(async () => {
    const tx = (await db()).transaction("projects", "readwrite");
    // An unsuccessful request and its transaction can both reject.
    void tx.done.catch(() => {});
    const saved = await tx.store.get(id);
    if (saved?._owner === owner && saved.isNew)
      await tx.store.put({ ...saved, isNew: false });
    await tx.done;
  });
}
export const listProjects = async (owner = scope): Promise<Project[]> =>
  ((await (await db()).getAll("projects")) as (Project & { _owner?: string })[])
    .filter((p) => p._owner === owner)
    .sort((a, b) => b.updatedAt - a.updatedAt);
export const deleteProject = async (id: string, owner = scope) => {
  const d = await db(),
    p = await d.get("projects", id);
  if (p?._owner !== owner) return;
  await d.delete("projects", id);
  const used = new Set(
    (await listProjects(owner)).flatMap((p) =>
      p.document.sources.map((s) => s.id),
    ),
  );
  for (const s of p.document.sources)
    if (!used.has(s.id)) {
      if (desktop()) {
        await desktop()!.deleteMedia([s.id]);
        continue;
      }
      const root = owner + ":" + s.id,
        media = await d.get("media", root);
      if (media?.format === "editai-media-chunks-v1")
        for (const key of media.keys)
          if (typeof key === "string" && key.startsWith(root + ":chunk:"))
            await d.delete("media", key);
      await d.delete("media", root);
      await removeDiskMedia(media);
    }
};
export const clearStorage = async () => {
  const owner = scope,
    d = await db();
  if (desktop())
    await desktop()!.deleteMedia([
      ...new Set(
        (await listProjects(owner)).flatMap((p) =>
          p.document.sources.map((s) => s.id),
        ),
      ),
    ]);
  for (const k of await d.getAllKeys("media")) {
    if (!String(k).startsWith(owner + ":")) continue;
    const media = await d.get("media", k);
    await d.delete("media", k);
    await removeDiskMedia(media);
  }
  for (const p of await listProjects(owner)) await d.delete("projects", p.id);
};

export const deleteUnusedMedia = async (id: string) => {
  const owner = scope;
  if (
    (await listProjects(owner)).some((p) =>
      p.document.sources.some((s) => s.id === id),
    )
  )
    return;
  if (desktop()) {
    await desktop()!.deleteMedia([id]);
    return;
  }
  const d = await db(),
    root = owner + ":" + id;
  const media = await d.get("media", root);
  const tx = d.transaction("media", "readwrite");
  void tx.done.catch(() => {});
  if (media?.format === "editai-media-chunks-v1")
    for (const key of media.keys)
      if (typeof key === "string" && key.startsWith(root + ":chunk:"))
        await tx.store.delete(key);
  await tx.store.delete(root);
  await tx.done;
  await removeDiskMedia(media);
};
