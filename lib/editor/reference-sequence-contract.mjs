// Shared bounds for an ordered first cut of original media. The timeline uses
// existing source indices, so the model never has to refer to a newly made UUID.
export const referenceSequenceSchema = {
  type: ["array", "null"],
  minItems: 1,
  maxItems: 80,
  items: {
    type: "object",
    additionalProperties: false,
    required: ["source", "start", "end", "speed", "muted", "zoom"],
    properties: {
      source: { type: "integer", minimum: 0 },
      start: { type: "number", minimum: 0 },
      end: { type: "number", minimum: 0.1 },
      speed: { type: "number", minimum: 0.25, maximum: 4 },
      muted: { type: "boolean" },
      zoom: { type: ["number", "null"], minimum: 1, maximum: 2.5 },
    },
  },
};

export function canAssembleReference(document, durations) {
  const { segments, texts, overlays } = document;
  if (!segments.length || texts?.length || overlays?.length ||
      document.audio?.length || document.audioClips?.length) return false;
  const used = new Set();
  return segments.every((clip) => {
    const source = clip.sourceIndex ?? clip.source;
    const a = clip.appearance;
    if (used.has(source) || clip.start !== 0 || clip.end !== durations[source] ||
        clip.speed !== 1 || clip.volume !== 1 || clip.audioCleanup || clip.fadeIn || clip.fadeOut ||
        (a && (a.cameraZoom || a.filter !== "Clear" || a.opacity !== 1 ||
          a.brightness || a.contrast !== 1 || a.saturation !== 1 || a.warmth ||
          a.rotation || a.flipX || a.flipY || Object.values(a.adjustments ?? {}).some(Boolean) ||
          !a.crop || a.crop.x !== 0 || a.crop.y !== 0 || a.crop.width !== 1 || a.crop.height !== 1)))
      return false;
    used.add(source);
    return true;
  });
}

export function validReferenceSequence(sequence, durations, available) {
  return Array.isArray(sequence) && sequence.length > 0 && sequence.length <= 80 &&
    sequence.every((row) =>
      row && Number.isInteger(row.source) && available.has(row.source) &&
      Number.isFinite(row.start) && row.start >= 0 &&
      Number.isFinite(row.end) && row.end - row.start >= 0.099 &&
      row.end <= durations[row.source] &&
      Number.isFinite(row.speed) && row.speed >= 0.25 && row.speed <= 4 &&
      typeof row.muted === "boolean" &&
      (row.zoom === null || (Number.isFinite(row.zoom) && row.zoom >= 1 && row.zoom <= 2.5)),
    );
}
