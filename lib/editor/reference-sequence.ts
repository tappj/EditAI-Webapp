import { canAssembleReference, validReferenceSequence } from "./reference-sequence-contract.mjs";
import { newSegment, validate, type Document } from "./model.ts";

export type ReferenceSequence = {
  source: number;
  start: number;
  end: number;
  speed: number;
  muted: boolean;
  zoom: number | null;
}[];

export function assembleReference(d: Document, sequence: ReferenceSequence): Document {
  const durations = d.sources.map((s) => s.duration);
  const available = new Set(d.segments
    .filter((clip) => d.sources[clip.sourceIndex].kind === "video")
    .map((clip) => clip.sourceIndex));
  if (!canAssembleReference(d, durations) || !validReferenceSequence(sequence, durations, available))
    throw Error("Eva returned an invalid footage sequence. Your edit is saved.");
  const next = {
    ...d,
    segments: sequence.map(({ source, start, end, speed, muted, zoom }) => {
      const segment = newSegment(source, end);
      if (zoom && zoom > 1) segment.appearance.cameraZoom = { start, end, scale: zoom, mode: "hold" };
      return { ...segment, start, speed, volume: muted ? 0 : 1, omitSpeechCaptions: muted || undefined };
    }),
  };
  validate(next);
  return next;
}
