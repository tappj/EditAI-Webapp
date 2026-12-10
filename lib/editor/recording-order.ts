// Read only atom headers and small metadata boxes so sorting never loads
// the video payload, including for multi-gigabyte QuickTime and MP4 clips.
type Box = { type: string; data: number; end: number };
const text = new TextDecoder();
const quickTimeEpoch = Date.UTC(1904, 0, 1);

async function* boxes(file: Blob, start: number, end: number) {
  for (let offset = start, count = 0; offset + 8 <= end && count < 512; count++) {
    const head = new DataView(await file.slice(offset, Math.min(end, offset + 16)).arrayBuffer());
    const type = String.fromCharCode(...new Uint8Array(head.buffer, 4, 4));
    const short = head.getUint32(0);
    const width = short === 1 ? 16 : 8;
    if (head.byteLength < width) return;
    const size = short === 1 ? Number(head.getBigUint64(8)) : short || end - offset;
    if (!Number.isSafeInteger(size) || size < width || offset + size > end) return;
    yield { type, data: offset + width, end: offset + size };
    offset += size;
  }
}

async function findBox(file: Blob, start: number, end: number, type: string) {
  for await (const box of boxes(file, start, end))
    if (box.type === type) return box;
}

function realDate(ms: number) {
  return Number.isFinite(ms) && ms > 0 && ms < Date.now() + 86400000 ? ms : undefined;
}

async function taggedDate(file: Blob, meta: Box) {
  // iPhone recordings commonly include the timezone in this metadata key.
  const start = meta.data + 4;
  const keys = await findBox(file, start, meta.end, "keys");
  if (!keys || keys.end - keys.data > 65536 || keys.end - keys.data < 8) return;
  const data = new DataView(await file.slice(keys.data, keys.end).arrayBuffer());
  let index = 0;
  for (let offset = 8, i = 1; offset + 8 <= data.byteLength; i++) {
    const length = data.getUint32(offset);
    if (length < 8 || offset + length > data.byteLength) break;
    if (text.decode(new Uint8Array(data.buffer, offset + 8, length - 8)) === "com.apple.quicktime.creationdate") {
      index = i;
      break;
    }
    offset += length;
  }
  if (!index) return;
  const list = await findBox(file, start, meta.end, "ilst");
  if (!list) return;
  const key = String.fromCharCode(index >>> 24, (index >>> 16) & 255, (index >>> 8) & 255, index & 255);
  const item = await findBox(file, list.data, list.end, key);
  if (!item) return;
  const entry = await findBox(file, item.data, item.end, "data");
  if (entry && entry.end - entry.data > 8 && entry.end - entry.data <= 256) {
    const date = await file.slice(entry.data + 8, entry.end).text();
    if (/^\d{4}-\d\d-\d\dT/.test(date)) return realDate(Date.parse(date.trim()));
  }
}

async function recordingDate(file: File) {
  if (!/\.(mov|mp4|m4v|3gp)$/i.test(file.name) &&
      !/^(video\/(quicktime|mp4|x-m4v|3gpp))\b/i.test(file.type)) return;
  const movie = await findBox(file, 0, file.size, "moov");
  if (!movie) return;
  const userData = await findBox(file, movie.data, movie.end, "udta");
  const meta = (userData && await findBox(file, userData.data, userData.end, "meta")) ||
    await findBox(file, movie.data, movie.end, "meta");
  if (meta) {
    const date = await taggedDate(file, meta);
    if (date !== undefined) return date;
  }
  const header = await findBox(file, movie.data, movie.end, "mvhd");
  if (!header || header.end - header.data < 8) return;
  const data = new DataView(await file.slice(header.data, Math.min(header.end, header.data + 12)).arrayBuffer());
  const version = data.getUint8(0);
  const seconds = version === 0 ? data.getUint32(4) :
    version === 1 && data.byteLength >= 12 ? Number(data.getBigUint64(4)) : 0;
  return realDate(quickTimeEpoch + seconds * 1000);
}

export async function orderRecordings(files: File[]) {
  if (files.length < 2) return files;
  const dated = await Promise.all(files.map(async (file) => ({
    file,
    time: (await recordingDate(file).catch(() => undefined)) ??
      realDate(file.lastModified) ?? Number.POSITIVE_INFINITY,
  })));
  return dated.sort((a, b) => a.time - b.time).map(({ file }) => file);
}
