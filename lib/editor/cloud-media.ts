import { FILE_STORAGE_ERROR, MEDIA_FILE_BYTES, SINGLE_UPLOAD_BYTES, UPLOAD_PART_BYTES } from "./storage-limits.mjs";

export async function uploadPrivateMedia(
  id: string, file: Blob, mime: string, headers: HeadersInit,
  checkActive: () => void, signal?: AbortSignal,
) {
  if (file.size > MEDIA_FILE_BYTES) throw Error(FILE_STORAGE_ERROR);
  const path = "/api/assets/" + id;
  const mediaHeaders = {
    ...Object.fromEntries(new Headers(headers)),
    "content-type": mime || "video/mp4",
    "x-file-name": encodeURIComponent(file instanceof File ? file.name : "Media"),
  };
  async function send<T = unknown>(url: string, init: RequestInit, retry = false): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      checkActive();
      let response: Response;
      try {
        response = await fetch(url, { ...init, signal });
      } catch (error) {
        if (!retry || attempt >= 2 || signal?.aborted) throw error;
        continue;
      }
      if (response.ok) return response.json<T>();
      if (retry && attempt < 2 && response.status >= 500) continue;
      const data = await response.json<{ error?: unknown }>().catch(() => null);
      throw Error(typeof data?.error === "string" ? data.error :
        "The private cloud could not save this source. The original is still on this device.");
    }
  }
  if (file.size <= SINGLE_UPLOAD_BYTES) {
    await send(path, { method: "PUT", headers: mediaHeaders, body: file }, true);
    return;
  }
  const token = crypto.randomUUID();
  const action = (kind: string) => path + "?upload=" + kind + "&token=" + token;
  try {
    const upload = await send<{ alreadySaved?: boolean; token?: string }>(action("start"), {
      method: "POST",
      headers: { ...mediaHeaders, "x-upload-size": String(file.size) },
    }, true);
    if (upload.alreadySaved) return;
    if (upload.token !== token) throw Error("The private backup did not start.");
    const parts = [];
    for (let offset = 0; offset < file.size; offset += UPLOAD_PART_BYTES) {
      parts.push(await send(action("part") + "&part=" + (parts.length + 1), {
        method: "PUT", headers,
        body: file.slice(offset, Math.min(file.size, offset + UPLOAD_PART_BYTES)),
      }, true));
    }
    await send(action("complete"), {
      method: "POST",
      headers: { ...Object.fromEntries(new Headers(headers)), "content-type": "application/json" },
      body: JSON.stringify({ parts }),
    }, true);
  } catch (error) {
    // The upload is scoped to this account and token, including after sign-out.
    void fetch(action("abort"), { method: "DELETE", headers }).catch(() => {});
    throw error;
  }
}
