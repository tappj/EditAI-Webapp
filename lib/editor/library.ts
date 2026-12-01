import { validate, type Document, type Source } from "./model.ts";

export type ReusableMediaRole = NonNullable<Source["libraryRole"]>;

export function reusableSources(doc: Document, role: ReusableMediaRole) {
  const main = new Set(doc.segments.map(({ sourceIndex }) => sourceIndex));
  const layers = new Set((role === "audio" ? doc.audio : doc.overlays)
    .map(({ sourceIndex }) => sourceIndex));
  return doc.sources.filter((source, index) => {
    if (role === "overlay" && source.kind === "audio") return false;
    if (role === "audio" && source.kind === "image") return false;
    if (source.libraryRole === role || (role === "audio" && source.kind === "audio"))
      return true;
    return layers.has(index) && !main.has(index);
  });
}

export function reuseSource(doc: Document, source: Source, role: ReusableMediaRole) {
  if (doc.sources.some(({ id }) => id === source.id)) return doc;
  const { id, name, duration, width, height, kind, mime, bytes } = source;
  return validate({
    ...doc,
    sources: [...doc.sources, { id, name, duration, width, height, kind, mime, bytes, libraryRole: role }],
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
