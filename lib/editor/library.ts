import { validate, type Document, type Project, type Source } from "./model.ts";

export type ReusableMediaRole = NonNullable<Source["libraryRole"]>;

export function reusableSources(doc: Document, role: ReusableMediaRole) {
  const main = new Set(doc.segments.map(({ sourceIndex }) => sourceIndex));
  const layers = new Set((role === "audio" ? doc.audio : doc.overlays).map(({ sourceIndex }) => sourceIndex));
  return doc.sources.filter((source, index) => {
    if (source.cleanupOf || source.primaryFootage || (main.has(index) && !source.libraryRole)) return false;
    if (role === "overlay" && source.kind === "audio") return false;
    if (role === "audio" && source.kind === "image") return false;
    // A legacy video with no import role may be original footage moved to an
    // overlay or audio track. Only independently imported media is reusable.
    return source.libraryRole === role ||
      (role === "audio" && source.kind === "audio") ||
      (source.libraryRole !== undefined && layers.has(index));
  });
}

type MediaIdentity = { bytes: number; digest: string };

export async function reusableMedia(
  projects: Project[],
  targetSources: Source[],
  targetId: string,
  role: ReusableMediaRole,
  identify: (source: Source) => Promise<MediaIdentity | null>,
) {
  const excluded = new Map(targetSources.map((source) => [source.id, source]));
  const candidates = new Map<string, Source>();
  for (const project of projects) {
    const { document } = project;
    const main = new Set(document.segments.map(({ sourceIndex }) => sourceIndex));
    document.sources.forEach((source, index) => {
      if (source.primaryFootage || (main.has(index) && !source.libraryRole)) excluded.set(source.id, source);
    });
    if (project.id === targetId) continue;
    for (const source of reusableSources(document, role)) {
      if (!candidates.has(source.id)) candidates.set(source.id, source);
    }
  }

  // Most files have unique sizes. Compare full content only for possible
  // matches, including old sources whose saved manifests lack a byte count.
  const available = [...candidates.values()].filter((source) => !excluded.has(source.id));
  const knownSizes = new Map<number, Source[]>();
  const unknown = new Set<Source>();
  for (const source of [...excluded.values(), ...available]) {
    if (source.bytes === undefined) unknown.add(source);
    else {
      const group = knownSizes.get(source.bytes) ?? [];
      group.push(source);
      knownSizes.set(source.bytes, group);
    }
  }

  const unknownIdentities = new Map<string, MediaIdentity | null>();
  if (available.length) {
    for (const source of unknown) unknownIdentities.set(source.id, await identify(source));
  }
  const seen = new Set<string>();
  const resolved = new Map<string, MediaIdentity | null>();
  async function identity(source: Source) {
    if (unknownIdentities.has(source.id)) return unknownIdentities.get(source.id)!;
    if (!resolved.has(source.id)) resolved.set(source.id, await identify(source));
    return resolved.get(source.id)!;
  }
  const result: Source[] = [];
  for (const source of available) {
    const size = source.bytes ?? unknownIdentities.get(source.id)?.bytes;
    if (size === undefined) continue;
    const peers = (knownSizes.get(size) ?? []).filter((peer) => peer.id !== source.id);
    for (const peer of unknown) {
      if (peer.id === source.id) continue;
      const bytes = unknownIdentities.get(peer.id)?.bytes;
      if (bytes === size || (bytes === undefined && excluded.has(peer.id))) peers.push(peer);
    }
    if (!peers.length) {
      result.push(source);
      continue;
    }
    const info = await identity(source);
    if (!info || seen.has(info.digest)) continue;
    let blocked = false;
    for (const peer of peers) {
      if (!excluded.has(peer.id)) continue;
      const protectedInfo = await identity(peer);
      if (!protectedInfo || protectedInfo.digest === info.digest) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      seen.add(info.digest);
      result.push(source);
    }
  }
  return result;
}

export function reuseSource(doc: Document, source: Source, role: ReusableMediaRole) {
  if (doc.sources.some(({ id }) => id === source.id)) return doc;
  const { id, name, duration, width, height, kind, mime, bytes, voiceRecording } = source;
  return validate({
    ...doc,
    sources: [...doc.sources, { id, name, duration, width, height, kind, mime, bytes, voiceRecording, libraryRole: role }],
  });
}

export function sourceIsUsed(doc: Document, index: number) {
  return [...doc.segments, ...doc.overlays, ...doc.audio].some(
    (item) => item.sourceIndex === index,
  );
}

// Permanent library removal is separate from undoable timeline deletion. Retained
// words keep their original IDs even when their source-array position changes.
export function removeUnusedSource(doc: Document, index: number) {
  if (!Number.isInteger(index) || !doc.sources[index])
    throw Error("Media not found.");
  if (sourceIsUsed(doc, index))
    throw Error("Remove this media's timeline clips first.");
  const cleanup = doc.sources.findIndex((source) => source.cleanupOf === doc.sources[index].id);
  if (cleanup >= 0)
    return removeUnusedSource(removeUnusedSource(doc, cleanup), index - Number(cleanup < index));
  const next = structuredClone(doc);
  next.sources.splice(index, 1);
  for (const item of [...next.segments, ...next.overlays, ...next.audio])
    if (item.sourceIndex > index) item.sourceIndex--;
  next.words = next.words
    .filter((word) => word.clip !== index)
    .map((word) => ({
      ...word,
      clip: word.clip > index ? word.clip - 1 : word.clip,
    }));
  if (next.quietCuts)
    next.quietCuts = next.quietCuts
      .filter((cut) => cut.clip !== index)
      .map((cut) => ({
        ...cut,
        clip: cut.clip > index ? cut.clip - 1 : cut.clip,
      }));
  if (next.speechRegions)
    next.speechRegions = next.speechRegions
      .filter((range) => range.clip !== index)
      .map((range) => ({
        ...range,
        clip: range.clip > index ? range.clip - 1 : range.clip,
      }));
  return validate(next);
}
