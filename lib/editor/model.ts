import { assignLanes, LANE_LIMITS } from "./lanes.ts";
import { evaTextFont, DEFAULT_TEXT_STYLE } from "./fonts.ts";
import type { ReferenceBox } from "./reference-calibration.ts";
import { isSpeechRecoveryOffset } from "./transcript.ts";
import {
  validMotion,
  validCameraZoom,
  type CameraZoom,
  validFades,
  splitEffects,
  type MotionSettings,
  type AudioFades,
} from "./motion.ts";
export type Word = {
  id: string;
  clip: number;
  start: number;
  end: number;
  text: string;
};
export type Source = {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  kind: "video" | "image" | "audio";
  mime: string;
  bytes?: number;
  libraryRole?: "overlay" | "audio";
  cleanupOf?: string;
  cleanupVersion?: number;
  hasAudio?: boolean;
  primaryFootage?: true;
  voiceRecording?: true;
  transcribed?: boolean;
  speechJob?: string;
  speechAlignment?: { job: string; until: number };
};
export type Appearance = MotionSettings & {
  cameraZoom?: CameraZoom;
  filter: string;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  crop: { x: number; y: number; width: number; height: number };
  opacity: number;
  adjustments?: Record<string, number>;
};
export type Segment = AudioFades & {
  omitSpeechCaptions?: boolean;
  audioCleanup?: boolean;
  audioCleanupVersion?: number;
  id: string;
  sourceIndex: number;
  start: number;
  end: number;
  speed: number;
  volume: number;
  appearance: Appearance;
};
export type TextLayer = {
  kind?: "caption" | "text";
  lane?: number;
  boxHeight?: number;
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  background: string;
  font: string;
  fontWeight?: number;
  italic?: boolean;
  outline: boolean;
  animation: string;
  animationOut?: string;
  animationDuration?: number;
  opacity?: number;
  outlineWidth?: number;
  outlineColor?: string;
  boxWidth?: number;
  alignment?: "left" | "center" | "right";
  letterSpacing?: number;
  lineSpacing?: number;
  shadowOpacity?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffset?: number;
  backgroundOpacity?: number;
  backgroundPadding?: number;
  backgroundRadius?: number;
  backgroundFit?: "tight" | "line";
  wordHighlightColor?: string;
  wordHighlightBackground?: string;
  wordHighlightScale?: number;
  wordIds?: string[];
  anchor?: { segmentId: string; start: number; end: number; audioSourceId?: string };
};
export function isCaptionLayer(layer: TextLayer) {
  return layer.kind === "caption" || !!layer.anchor;
}
export type Overlay = AudioFades & {
  audioCleanup?: boolean;
  audioCleanupVersion?: number;
  /** Free rotation in canvas degrees, in addition to the source's quarter turns. */
  rotation?: number;
  height?: number;
  lane?: number;
  speed?: number;
  volume?: number;
  appearance?: Appearance;
  id: string;
  sourceIndex: number;
  start: number;
  end: number;
  sourceStart: number;
  x: number;
  y: number;
  width: number;
  opacity: number;
};
export type AudioLayer = {
  audioCleanup?: boolean;
  audioCleanupVersion?: number;
  muted?: boolean;
  speed?: number;
  id: string;
  sourceIndex: number;
  start: number;
  end: number;
  sourceStart: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  lane: number;
};
export type Document = {
  segments: Segment[];
  sources: Source[];
  texts: TextLayer[];
  overlays: Overlay[];
  audio: AudioLayer[];
  words: Word[];
  quietCutVersion?: number;
  wordAudioBounds?: Record<
    string,
    { start: number; end: number; leadingSpeech?: boolean; trailingSpeech?: boolean }
  >;
  quietCuts?: { clip: number; start: number; end: number }[];
  speechRegions?: { clip: number; start: number; end: number }[];
  canvas: "original" | "9:16" | "16:9" | "1:1";
  framing: "fit" | "fill";
  captionStyle?: Partial<
    Omit<TextLayer, "id" | "text" | "anchor" | "start" | "end" | "wordIds">
  >;
  captionFormat: "standard" | "boxed" | "single";
};
export type Project = {
  id: string;
  title: string;
  document: Document;
  updatedAt: number;
  thumbnail?: string;
  isNew?: boolean;
  firstCutTask?: {
    batchGrant?: string;
    batchRunId?: string;
    batchAdmission?: {
      runId: string;
      items: { project: string; job: string; sources: string[] }[];
      autoCut: boolean;
      addCaptions: boolean;
    };
    autoCut?: boolean;
    addCaptions?: boolean;
    id: string;
    status: "pending" | "complete" | "cancelled" | "failed";
    progress: number;
    provider: string;
    startedAt: number;
    failureMessage?: string;
    retryAt?: number;
    retryCount?: number;
  };
};
export const appearance = (): Appearance => ({
  filter: "Clear",
  brightness: 0,
  contrast: 1,
  saturation: 1,
  warmth: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
  crop: { x: 0, y: 0, width: 1, height: 1 },
  opacity: 1,
  adjustments: {},
});
export const newDocument = (): Document => ({
  segments: [],
  sources: [],
  texts: [],
  overlays: [],
  audio: [],
  words: [],
  canvas: "original",
  framing: "fit",
  captionFormat: "standard",
});
export const newSegment = (i: number, duration: number): Segment => ({
  id: crypto.randomUUID(),
  sourceIndex: i,
  start: 0,
  end: duration,
  speed: 1,
  volume: 1,
  appearance: appearance(),
});
export const segmentDuration = (s: Segment) => (s.end - s.start) / s.speed;
export const duration = (d: Document) =>
  d.segments.reduce((a, s) => a + segmentDuration(s), 0);
export function audioSourceIndex(d: Document, clip: Segment | Overlay | AudioLayer) {
  if (!clip.audioCleanup) return clip.sourceIndex;
  const sourceId = d.sources[clip.sourceIndex]?.id;
  const cleaned = d.sources.findIndex((source) => source.cleanupOf === sourceId &&
    (source.cleanupVersion ?? 1) === (clip.audioCleanupVersion ?? 1));
  return cleaned < 0 ? clip.sourceIndex : cleaned;
}
export function atTime(d: Document, t: number) {
  let cursor = 0;
  for (let i = 0; i < d.segments.length; i++) {
    const s = d.segments[i],
      n = segmentDuration(s);
    if (t < cursor + n || i === d.segments.length - 1)
      return {
        segment: s,
        index: i,
        offset: cursor,
        sourceTime: s.start + Math.min(n, Math.max(0, t - cursor)) * s.speed,
      };
    cursor += n;
  }
  return null;
}
export function validate(d: Document) {
  const finite = (n: number, a: number, b: number) =>
    Number.isFinite(n) && n >= a && n <= b;
  if (
    !d ||
    !Array.isArray(d.segments) ||
    !d.segments.length ||
    d.segments.length > 500 ||
    d.sources.length > 100 ||
    d.texts.length > 3000 ||
    d.overlays.length > 100 ||
    d.audio.length > 100
  )
    throw Error("This project exceeds the editor limits.");
  const cleanedSources = new Map<string, Set<number>>();
  for (const source of d.sources) {
    if (source.cleanupOf !== undefined) {
      const original = d.sources.find((entry) => entry.id === source.cleanupOf);
      const version = source.cleanupVersion ?? 1;
      const versions = cleanedSources.get(source.cleanupOf) ?? new Set<number>();
      if (!original || original.cleanupOf !== undefined || original.kind === "image" ||
          source.kind !== "audio" || source.duration !== original.duration ||
          !Number.isSafeInteger(version) || version < 1 || versions.has(version))
        throw Error("Invalid cleaned audio source.");
      versions.add(version);
      cleanedSources.set(source.cleanupOf, versions);
    }
    const progress = source.speechAlignment;
    if (
      progress &&
      (!/^trx_[a-zA-Z0-9_-]{1,160}$/.test(progress.job) ||
        !Number.isFinite(progress.until) ||
        progress.until < 0 ||
        progress.until > source.duration ||
        (!isSpeechRecoveryOffset(progress.until) &&
          Math.abs(progress.until - source.duration) > 0.00001))
    )
      throw Error("Invalid speech recovery state.");
  }
  for (const clip of [...d.segments, ...d.overlays, ...d.audio]) {
    const source = d.sources[clip.sourceIndex];
    if (source?.cleanupOf !== undefined || (clip.audioCleanup !== undefined &&
        (typeof clip.audioCleanup !== "boolean" ||
          (clip.audioCleanup && !cleanedSources.get(source?.id)?.has(clip.audioCleanupVersion ?? 1)))))
      throw Error("Invalid clip audio cleanup.");
  }
  const ids = new Set();
  if (
    d.speechRegions !== undefined &&
    (!Array.isArray(d.speechRegions) ||
      d.speechRegions.length > 20000 ||
      d.speechRegions.some(
        (region) =>
          !region ||
          !Number.isInteger(region.clip) ||
          !d.sources[region.clip] ||
          d.sources[region.clip].kind === "image" ||
          !finite(region.start, 0, d.sources[region.clip].duration) ||
          !finite(region.end, 0, d.sources[region.clip].duration + 0.01) ||
          region.end <= region.start,
      ))
  )
    throw Error("Invalid measured speech ranges.");
  for (const s of d.segments) {
    const src = d.sources[s.sourceIndex],
      a = s.appearance,
      c = a?.crop;
    if (
      ids.has(s.id) ||
      !src ||
      src.kind === "audio" ||
      !finite(s.start, 0, src.duration) ||
      !finite(s.end, 0.1, src.duration + 0.01) ||
      s.end - s.start < 0.099 ||
      !finite(s.speed, 0.25, 4) ||
      !finite(s.volume, 0, 1) ||
      !a ||
      !c ||
      !finite(c.x, 0, 0.95) ||
      !finite(c.y, 0, 0.95) ||
      !finite(c.width, 0.05, 1) ||
      !finite(c.height, 0.05, 1) ||
      c.x + c.width > 1.001 ||
      c.y + c.height > 1.001 ||
      !finite(a.opacity, 0, 1) ||
      !Number.isInteger(a.rotation) ||
      !finite(a.rotation, 0, 3) ||
      !finite(a.brightness, -0.9, 1) ||
      !finite(a.contrast, 0, 3) ||
      !finite(a.saturation, 0, 3) ||
      !filters.includes(a.filter) ||
      !validFades(s) ||
      !validMotion(a) ||
      !validCameraZoom(a.cameraZoom)
    )
      throw Error("This edit would create an invalid clip.");
    if (Object.values(a.adjustments || {}).some((v) => !finite(v, -1, 1)))
      throw Error("Invalid color adjustment.");
    ids.add(s.id);
  }
  const len = duration(d);
  if (len < 0.3 || len > 7200)
    throw Error("Keep between 0.3 seconds and two hours of video.");
  for (const t of d.texts) {
    if (
      typeof t.text !== "string" ||
      t.text.length > 2000 ||
      !finite(t.x, 0, 1) ||
      !finite(t.y, 0, 1) ||
      !finite(t.size, 0.01, 0.3) ||
      (t.fontWeight != null &&
        (!Number.isInteger(t.fontWeight) || !finite(t.fontWeight, 300, 900))) ||
      (t.italic !== undefined && typeof t.italic !== "boolean") ||
      !finite(t.start, 0, 7200) ||
      !finite(t.end, 0, 7200) ||
      t.end <= t.start ||
      (t.boxHeight != null && !finite(t.boxHeight, 0.03, 1)) ||
      (t.boxWidth != null && !finite(t.boxWidth, 0.05, 1)) ||
      !/^#[a-f0-9]{6}$/i.test(t.color) ||
      (t.backgroundFit !== undefined && t.backgroundFit !== "tight" && t.backgroundFit !== "line") ||
      [t.wordHighlightColor, t.wordHighlightBackground].some((color) =>
        color !== undefined && color !== "transparent" && !/^#[a-f0-9]{6}$/i.test(color)) ||
      (t.wordHighlightScale !== undefined && !finite(t.wordHighlightScale, 1, 1.24)) ||
      (t.wordIds !== undefined && (!Array.isArray(t.wordIds) || t.wordIds.length > 2000 ||
        t.wordIds.some((id) => typeof id !== "string" || !id.length || id.length > 128))) ||
      !validMotion(
        {
          animationIn: t.animation,
          animationOut: t.animationOut,
          animationDuration: t.animationDuration,
        },
        true,
      )
    )
      throw Error("Invalid text layer.");
  }
  for (const o of d.overlays) {
    if (
      !d.sources[o.sourceIndex] ||
      d.sources[o.sourceIndex].kind === "audio" ||
      !finite(o.start, 0, len) ||
      !finite(o.end, o.start + 0.01, len) ||
      !finite(o.sourceStart, 0, d.sources[o.sourceIndex].duration) ||
      (d.sources[o.sourceIndex].kind !== "image" &&
        o.sourceStart + (o.end - o.start) * (o.speed ?? 1) >
          d.sources[o.sourceIndex].duration + 0.05) ||
      !finite(o.x, 0, 1) ||
      !finite(o.y, 0, 1) ||
      !finite(o.width, 0.1, 1) ||
      (o.height != null && !finite(o.height, 0.03, 1)) ||
      !finite(o.speed ?? 1, 0.25, 4) ||
      !finite(o.volume ?? 0, 0, 1) ||
      !finite(o.opacity, 0, 1) ||
      !finite(o.rotation ?? 0, -180, 180) ||
      !validFades(o) ||
      !validMotion(o.appearance || {}) ||
      !validCameraZoom(o.appearance?.cameraZoom)
    )
      throw Error("Invalid overlay.");
  }
  for (const a of d.audio) {
    if (
      !d.sources[a.sourceIndex] ||
      d.sources[a.sourceIndex].kind === "image" ||
      !finite(a.start, 0, len) ||
      !finite(a.end, a.start + 0.01, len) ||
      !finite(a.sourceStart, 0, d.sources[a.sourceIndex].duration) ||
      a.sourceStart + (a.end - a.start) * (a.speed ?? 1) >
        d.sources[a.sourceIndex].duration + 0.05 ||
      !finite(a.speed ?? 1, 0.25, 4) ||
      !finite(a.volume, 0, 1) ||
      !Number.isInteger(a.lane) ||
      a.lane < 0 ||
      a.lane >= LANE_LIMITS.audio ||
      !finite(a.fadeIn, 0, 10) ||
      !finite(a.fadeOut, 0, 10)
    )
      throw Error("Invalid audio layer.");
    if (
      d.audio.some(
        (b) =>
          b.id !== a.id &&
          b.lane === a.lane &&
          a.start < b.end &&
          a.end > b.start,
      )
    )
      throw Error("Audio clips on the same lane cannot overlap.");
  }
  for (const caption of [true, false])
    assignLanes(
      d.texts
        .filter((t) => (t.kind === "caption" || !!t.anchor) === caption)
        .map((t) => ({ ...t, ...textTiming(d, t) })),
      LANE_LIMITS.texts,
    );

  assignLanes(d.overlays, LANE_LIMITS.overlays);
  return d;
}
export function split(d: Document, id: string, sourceTime: number) {
  const out = structuredClone(d),
    i = out.segments.findIndex((s) => s.id === id),
    s = out.segments[i];
  if (!s || sourceTime - s.start < 0.1 || s.end - sourceTime < 0.1)
    throw Error("Move the playhead at least 0.1 seconds from an edge.");
  const right = {
    ...structuredClone(s),
    id: crypto.randomUUID(),
    start: sourceTime,
  };
  s.end = sourceTime;
  splitEffects(s, right);
  out.segments.splice(i + 1, 0, right);
  out.texts = out.texts.flatMap((t) => {
    if (t.anchor?.segmentId !== id) return [t];
    const anchor = t.anchor;
    const left =
      anchor.start < sourceTime
        ? { ...t, anchor: { ...anchor, end: Math.min(anchor.end, sourceTime) } }
        : null;
    const r =
      anchor.end > sourceTime
        ? {
            ...t,
            id: crypto.randomUUID(),
            anchor: {
              segmentId: right.id,
              start: Math.max(anchor.start, sourceTime),
              end: anchor.end,
            },
          }
        : null;
    return [left, r].filter(Boolean) as TextLayer[];
  });
  return validate(out);
}
export function textTiming(d: Document, t: TextLayer) {
  if (!t.anchor) return { start: t.start, end: t.end };
  if (t.anchor.audioSourceId) {
    const audio = d.audio.find((a) => a.id === t.anchor!.segmentId);
    if (!audio || d.sources[audio.sourceIndex]?.id !== t.anchor.audioSourceId)
      return { start: -1, end: -1 };
    const speed = audio.speed ?? 1;
    return {
      start: audio.start + Math.max(0, t.anchor.start - audio.sourceStart) / speed,
      end: Math.min(audio.end, audio.start + (t.anchor.end - audio.sourceStart) / speed),
    };
  }
  let p = 0;
  for (const s of d.segments) {
    if (s.id === t.anchor.segmentId)
      return {
        start: p + (Math.max(s.start, t.anchor.start) - s.start) / s.speed,
        end: p + (Math.min(s.end, t.anchor.end) - s.start) / s.speed,
      };
    p += segmentDuration(s);
  }
  return { start: -1, end: -1 };
}
const fittedDocuments = new WeakSet<Document>();

// Existing free layers use the picture under their start as their sync point.
// Caption word anchors already travel with the source clip.
export function fitTimelineLayers(d: Document, before?: Document) {
  const end = duration(d);
  const movedAudio = new Set<string>();
  if (before && !fittedDocuments.has(d) &&
      (d.segments.length !== before.segments.length || d.segments.some((clip, index) => {
        const prior = before.segments[index];
        return !prior || prior.id !== clip.id || prior.start !== clip.start ||
          prior.end !== clip.end || prior.speed !== clip.speed;
      }))) {
    let offset = 0;
    const positions = d.segments.map((clip) => {
      const start = offset;
      offset += segmentDuration(clip);
      return { clip, start };
    });
    const byId = new Map(positions.map((entry) => [entry.clip.id, entry]));
    const existing = new Set(before.segments.map((clip) => clip.id));
    for (const track of ["texts", "overlays", "audio"] as const) {
      const priorLayers = new Map(before[track].map((layer) => [layer.id, layer]));
      for (const layer of d[track]) {
        const prior = priorLayers.get(layer.id);
        if (!prior || ("anchor" in layer && layer.anchor) ||
            prior.start !== layer.start || prior.end !== layer.end) continue;
        const anchor = atTime(before, prior.start);
        if (!anchor) continue;
        const original = anchor.segment;
        const retained = byId.get(original.id);
        const contains = (clip: Segment) =>
          anchor.sourceTime >= clip.start - 0.00001 && anchor.sourceTime < clip.end;
        const splitPiece = positions.find(({ clip }) => !existing.has(clip.id) &&
          clip.sourceIndex === original.sourceIndex && clip.start >= original.start &&
          clip.end <= original.end && contains(clip));
        const target = retained && contains(retained.clip) ? retained : splitPiece ?? retained;
        const following = before.segments.slice(anchor.index + 1).find(({ id }) => byId.has(id));
        const start = target
          ? target.start + Math.max(0, Math.min(target.clip.end, anchor.sourceTime) - target.clip.start) / target.clip.speed
          : following ? byId.get(following.id)!.start : Math.min(prior.start, end);
        const delta = start - prior.start;
        if (Math.abs(delta) < 0.000001) continue;
        layer.start = start;
        layer.end += delta;
        if (track === "audio") movedAudio.add(layer.id);
      }
    }
  }

  d.texts = d.texts.filter((text) => {
    const timing = textTiming(d, text);
    return timing.start >= 0 && timing.start < end - 0.01 && timing.end > timing.start;
  });
  for (const text of d.texts) if (!text.anchor) text.end = Math.min(text.end, end);
  d.overlays = d.overlays.filter((layer) => layer.start < end - 0.01);
  d.audio = d.audio.filter((layer) => layer.start < end - 0.01);
  for (const layer of [...d.overlays, ...d.audio]) layer.end = Math.min(layer.end, end);
  if (movedAudio.size) {
    const occupied = d.audio.filter((clip) => !movedAudio.has(clip.id));
    for (const clip of d.audio.filter((item) => movedAudio.has(item.id))) {
      const available = (lane: number) => !occupied.some((other) =>
        other.lane === lane && other.start < clip.end && clip.start < other.end);
      if (!available(clip.lane)) {
        const lane = Array.from({ length: LANE_LIMITS.audio }, (_, i) => i).find(available);
        if (lane === undefined) throw Error("All audio tracks are occupied at the new clip positions.");
        clip.lane = lane;
      }
      occupied.push(clip);
    }
  }
  validate(d);
  if (before) fittedDocuments.add(d);
  return d;
}

type CaptionSource = Pick<Segment, "sourceIndex" | "start" | "end" | "omitSpeechCaptions" | "volume">;

export function captionWordsForSegment(d: Document, segment: CaptionSource) {
  if (segment.omitSpeechCaptions && segment.volume === 0) return [];
  return d.words.flatMap((word) => {
    if (word.clip !== segment.sourceIndex || isNonSpeechMarker(word.text))
      return [];
    const measured = d.wordAudioBounds?.[word.id];
    const onset = measured?.leadingSpeech
      ? Math.max(word.start, measured.start)
      : word.start;
    const offset = measured?.trailingSpeech ? Math.min(word.end, measured.end) : word.end;
    const middle = (onset + offset) / 2;
    // A clipped timestamp tail on the wrong side of a join must not emit
    // another caption. Keep a word on the segment containing its center.
    if (offset <= onset || middle < segment.start || middle >= segment.end)
      return [];
    const start = Math.max(segment.start, onset);
    const end = Math.min(segment.end, offset);
    if (end - start + 1e-6 < (offset - onset) / 2) return [];
    return [{ ...word, start, end }];
  });
}
export function voiceCaptionClips(d: Document) {
  return d.audio.filter((clip) => {
    const source = d.sources[clip.sourceIndex];
    return !clip.muted && clip.volume > 0 && source?.kind === "audio" &&
      (source.voiceRecording || /^Voice recording .+\.wav$/i.test(source.name));
  });
}

export function captions(d: Document, format = d.captionFormat, voiceOnly = false) {
  const out = structuredClone(d);
  out.texts = out.texts.filter((t) => !isCaptionLayer(t) || (voiceOnly && !t.anchor?.audioSourceId));
  out.captionFormat = format;
  let cursor = 0;
  const placements: { segment: CaptionSource & Pick<Segment, "id" | "speed">;
    at: number; next?: Segment; audioSourceId?: string }[] =
    (voiceOnly ? [] : out.segments).map((segment, index) => {
      const at = cursor;
      cursor += segmentDuration(segment);
      return { segment, at, next: out.segments[index + 1] };
    });
  for (const clip of voiceCaptionClips(out)) {
    const speed = clip.speed ?? 1;
    placements.push({
      segment: { sourceIndex: clip.sourceIndex, volume: clip.volume, id: clip.id,
        start: clip.sourceStart, end: clip.sourceStart + (clip.end - clip.start) * speed, speed },
      at: clip.start,
      audioSourceId: out.sources[clip.sourceIndex].id,
    });
  }
  for (const { segment: s, at, next, audioSourceId } of placements) {
    const words = captionWordsForSegment(out, s);
    let group: Word[] = [];
    const emit = () => {
      if (!group.length) return;
      if (
        group.length === 1 &&
        (out.quietCutVersion ?? 0) >= 9 &&
        next?.sourceIndex === s.sourceIndex &&
        next.start - s.end >= 0.15 &&
        group[0].id === words.at(-1)?.id &&
        s.end - group[0].end <= 0.35 &&
        isDisposableConnector(
          group[0],
          out.words.filter(
            (word) =>
              word.clip === next.sourceIndex &&
              word.start >= next.start - 0.02 &&
              word.start < next.end &&
              !isNonSpeechMarker(word.text),
          ),
        )
      ) {
        group = [];
        return;
      }
      const a = Math.max(s.start, group[0].start - 0.02),
        b = Math.min(s.end, group.at(-1)!.end + 0.06);
      out.texts.push({
        kind: "caption",
        id: crypto.randomUUID(),
        text: group.map((w) => w.text).join(" "),
        start: at + (a - s.start) / s.speed,
        end: at + (b - s.start) / s.speed,
        x: 0.5,
        y: format === "boxed" ? 0.5 : 0.78,
        size: 0.055,
        color: "#ffffff",
        background: "transparent",
        ...DEFAULT_TEXT_STYLE,
        animation: "none",
        ...out.captionStyle,
        anchor: { segmentId: s.id, start: a, end: b, ...(audioSourceId && { audioSourceId }) },
        wordIds: group.map(({ id }) => id),
      });
      const current = out.texts.at(-1)!;
      const prior = out.texts.at(-2);
      if (
        prior?.anchor?.segmentId === s.id &&
        current.anchor &&
        prior.anchor.end > current.anchor.start
      ) {
        if (current.anchor.start > prior.anchor.start + 0.001) {
          prior.anchor.end = current.anchor.start;
          prior.end = current.start;
        } else {
          prior.text += " " + current.text;
          prior.wordIds = [...prior.wordIds!, ...current.wordIds!];
          prior.anchor.end = Math.max(prior.anchor.end, current.anchor.end);
          prior.end = Math.max(prior.end, current.end);
          out.texts.pop();
        }
      }
      group = [];
    };
    for (let wi = 0; wi < words.length; wi++) {
      const w = words[wi],
        max = format === "single" ? 1 : format === "boxed" ? 4 : 6;
      const sentenceTail =
        format === "standard" &&
        group.length <= max &&
        /[.!?]$/.test(w.text) &&
        (wi === words.length - 1 || words[wi + 1].start - w.end > 0.2) &&
        (w.end - group[0]?.start) / s.speed <= 3.2;
      if (
        group.length &&
        ((!sentenceTail &&
          (group.length >= max ||
            group.map((x) => x.text).join(" ").length + w.text.length >
              (format === "boxed" ? 28 : 42))) ||
          w.start - group.at(-1)!.end > 0.45 ||
          (w.end - group[0].start) / s.speed >
            (format === "standard" ? 3.0 : 2.2))
      )
        emit();
      group.push(w);
      if (/[.!?]$/.test(w.text)) emit();
    }
    emit();
  }
  return out;
}
export const filters = [
  "Clear",
  "Warm",
  "Cool",
  "Grey",
  "Tinted",
  "Vivid",
  "Dramatic",
  "Vintage",
  "Fade",
  "Noir",
  "Clarendon",
  "Juno",
  "Gingham",
  "Lark",
];
export function cssFilter(a: Appearance) {
  const named: Record<string, string> = {
    Clear: "",
    Warm: "sepia(.18) saturate(1.1)",
    Cool: "hue-rotate(12deg) saturate(.9)",
    Grey: "grayscale(1)",
    Tinted: "sepia(.25) hue-rotate(310deg)",
    Vivid: "saturate(1.5) contrast(1.1)",
    Dramatic: "contrast(1.35) saturate(.85)",
    Vintage: "sepia(.35) contrast(.9)",
    Fade: "contrast(.8) brightness(1.1)",
    Noir: "grayscale(1) contrast(1.5)",
    Clarendon: "contrast(1.2) saturate(1.3)",
    Juno: "sepia(.2) saturate(1.3)",
    Gingham: "contrast(.85) brightness(1.05)",
    Lark: "brightness(1.1) saturate(.8)",
  };
  return `${named[a.filter] || ""} brightness(${1 + a.brightness}) contrast(${a.contrast}) saturate(${a.saturation}) ${a.warmth ? "sepia(" + Math.abs(a.warmth) * 0.4 + ")" : ""}`;
}
type CutRange = { start: number; end: number };

function isDisposableConnector(word: Word, following: Word[]): boolean {
  if (following.length < 3 || /[!?]$/.test(word.text.trim())) return false;
  const text = word.text.trim().toLowerCase().replace(/[,.…]+$/u, "");
  const next = following[0].text.trim().toLowerCase().replace(/[^a-z]+$/u, "");
  if (["um", "uh", "erm", "er"].includes(text)) return true;
  if (text === "so") return ["if", "when"].includes(next);
  return text === "and" && ["then", "if", "when"].includes(next);
}

export function applyCuts(
  d: Document,
  cuts: { clip: number; start: number; end: number; segmentId?: string }[],
  finalize?: (ranges: CutRange[], segment: Segment) => CutRange[],
) {
  const out = structuredClone(d),
    texts = out.texts;
  out.texts = texts.filter((t) => !t.anchor || t.anchor.audioSourceId);
  out.segments = out.segments.flatMap((s) => {
    let keep = [{ start: s.start, end: s.end }];
    const matching = cuts.filter((c) => c.clip === s.sourceIndex && (!c.segmentId || c.segmentId === s.id));
    if (!matching.length && !finalize) {
      out.texts.push(...texts.filter((text) => text.anchor?.segmentId === s.id));
      return [s];
    }
    for (const c of matching) {
      if (
        !Number.isFinite(c.start) ||
        !Number.isFinite(c.end) ||
        c.end <= c.start
      )
        throw Error("Unsafe cut range.");
      keep = keep.flatMap((k) =>
        c.end <= k.start || c.start >= k.end
          ? [k]
          : [
              { start: k.start, end: Math.max(k.start, c.start) },
              { start: Math.min(k.end, c.end), end: k.end },
            ].filter((x) => x.end - x.start >= 0.1),
      );
    }
    return (finalize ? finalize(keep, s) : keep).map((k, i) => {
      const piece = {
        ...structuredClone(s),
        id: i ? crypto.randomUUID() : s.id,
        ...k,
      };
      for (const t of texts.filter((t) => t.anchor?.segmentId === s.id)) {
        const a = Math.max(t.anchor!.start, k.start),
          b = Math.min(t.anchor!.end, k.end);
        if (b > a)
          out.texts.push({
            ...t,
            id: crypto.randomUUID(),
            anchor: { segmentId: piece.id, start: a, end: b },
          });
      }
      return piece;
    });
  });
  return fitTimelineLayers(out, d);
}
// Automatic edits use the union of all proposed removals. Sequential slicing
// used to strand frame-sized, wordless islands between two acoustic cuts.
export function isNonSpeechMarker(text: string) {
  const tag = /^\[([^\[\]]+)\]$|^\(([^()]+)\)$/.exec(text.trim());
  return Boolean(tag &&
    /^(?:cough(?:s|ing)?|clear(?:s|ing)? (?:his |her |their )?throat|throat[- ]clear(?:ing)?|blow(?:s|ing)?(?: (?:into|on) (?:the )?(?:mic|microphone))?|(?:mic(?:rophone)? )?wind(?: noise)?)$/i.test(
      (tag[1] ?? tag[2]).trim(),
    ));
}
export function applyAutomaticCuts(
  d: Document,
  cuts: { clip: number; start: number; end: number }[],
) {
  const byClip = new Map<
    number,
    { clip: number; start: number; end: number }[]
  >();
  // Timed event labels can identify an interruption even when voice activity
  // fires on it. Protect both transcript times and measured edges of real words.
  const events = d.words.filter((word) => isNonSpeechMarker(word.text));
  const spokenWords = events.length ? d.words.filter((word) => !isNonSpeechMarker(word.text)) : [];
  const labeledCuts = events.filter((event) =>
    !spokenWords.some((word) => {
      if (word.clip !== event.clip) return false;
      const bounds = d.wordAudioBounds?.[word.id];
      return Math.min(word.start, bounds?.start ?? word.start) < event.end &&
        Math.max(word.end, bounds?.end ?? word.end) > event.start;
    }),
  );
  for (const cut of [...cuts, ...labeledCuts]) {
    if (
      !Number.isFinite(cut.start) ||
      !Number.isFinite(cut.end) ||
      cut.end <= cut.start
    )
      throw Error("Unsafe cut range.");
    const list = byClip.get(cut.clip) || [];
    list.push({ clip: cut.clip, start: cut.start, end: cut.end });
    byClip.set(cut.clip, list);
  }
  const removedIds = new Set(
    d.words
      .filter((word) =>
        cuts.some(
          (c) =>
            c.clip === word.clip &&
            c.start <= word.start + 0.001 &&
            c.end >= word.end - 0.001,
        ),
      )
      .map((word) => word.id),
  );
  const removedWord = (word: Word) => removedIds.has(word.id);
  const keptWords = d.words.filter(
    (w) => !removedWord(w) && !isNonSpeechMarker(w.text),
  );
  // Transcript timestamps can stop before the audible end of a rejected take.
  // Match its edges to locally measured audio, without using a caption gap to
  // delete independent speech or crossing a retained word's acoustic boundary.
  if ((d.quietCutVersion ?? 0) >= 5) {
    for (const [clip, list] of byClip) {
      const retained = keptWords.filter((w) => w.clip === clip);
      const rejectedWords = d.words.filter(
        (w) => w.clip === clip && removedWord(w) && !isNonSpeechMarker(w.text),
      );
      const regions = (d.speechRegions || []).filter(
        (region) => region.clip === clip,
      );
      for (const cut of list) {
        const rejected = rejectedWords.filter(
          (w) => w.start >= cut.start && w.end <= cut.end,
        );
        if (!rejected.length) continue;
        const first = rejected[0],
          last = rejected.at(-1)!;
        const firstBound = d.wordAudioBounds?.[first.id];
        const lastBound = d.wordAudioBounds?.[last.id];
        let start =
          firstBound && Number.isFinite(firstBound.start)
            ? Math.min(cut.start, Math.max(first.start - 0.2, firstBound.start))
            : cut.start;
        let end =
          lastBound && Number.isFinite(lastBound.end)
            ? Math.max(cut.end, Math.min(last.end + 0.2, lastBound.end))
            : cut.end;
        const takeRegions = new Set(
          regions.filter(
            (region) =>
              rejected.some(
                (w) => w.start < region.end && w.end > region.start,
              ) &&
              !retained.some(
                (w) => w.start < region.end && w.end > region.start,
              ),
          ),
        );
        for (const region of takeRegions) {
          if (region.start <= first.end && region.start >= first.start - 0.2)
            start = Math.min(start, region.start - 0.03);
          if (region.end >= last.start && region.end <= last.end + 0.2)
            end = Math.max(end, region.end + 0.03);
        }
        for (const region of regions) {
          if (!takeRegions.has(region)) {
            // Untranscribed speech remains independent evidence. An adjacent
            // rejected take does not authorize absorbing it into the removal.
            if (region.end <= cut.start) start = Math.max(start, region.end);
            if (region.start >= cut.end) end = Math.min(end, region.start);
          }
        }
        for (const word of retained) {
          const bound = d.wordAudioBounds?.[word.id];
          if (word.end <= cut.start)
            start = Math.max(
              start,
              Math.min(
                cut.start,
                Math.max(word.end, bound?.end ?? word.end) + 0.02,
              ),
            );
          if (word.start >= cut.end)
            end = Math.min(
              end,
              Math.max(
                cut.end,
                Math.min(word.start, bound?.start ?? word.start) - 0.02,
              ),
            );
        }
        // A rejected word may be stamped over the final syllable of the
        // retained word before it. If separate voiced regions establish the
        // boundary, keep that syllable and start the cut within their gap.
        const precedingRegion = regions.find((region) =>
          region.start < first.start && region.end > first.start &&
          region.end - first.start <= 0.35 &&
          retained.some((word) =>
            word.end <= first.start && word.end > region.start &&
            word.start < region.end && first.start - word.end < 0.12));
        const separatedTake = precedingRegion && regions.some((region) =>
          region.start >= precedingRegion.end + 0.14 && region.start < last.end &&
          region.end > first.start);
        cut.start = separatedTake
          ? Math.min(cut.end - 0.02, precedingRegion.end + 0.025)
          : Math.max(0, Math.min(cut.start, start));
        cut.end = Math.min(
          d.sources[clip]?.duration ?? cut.end,
          Math.max(cut.end, end),
        );
      }
    }
  }
  const normalized = [];
  for (const [clip, list] of byClip) {
    const merged: typeof list = [];
    for (const next of list.sort((a, b) => a.start - b.start)) {
      const last = merged.at(-1);
      if (last && next.start <= last.end)
        last.end = Math.max(last.end, next.end);
      else merged.push({ ...next });
    }
    for (const cut of merged) {
      const before = keptWords
        .filter((w) => w.clip === clip && w.end <= cut.start)
        .at(-1);
      const after = keptWords.find(
        (w) => w.clip === clip && w.start >= cut.end,
      );
      const firstRemoved = d.words.find(
        (w) =>
          w.clip === clip &&
          removedWord(w) &&
          w.start >= cut.start &&
          w.start < cut.end,
      );
      // Local acoustic cuts already protect measured speech. Adding a second
      // fixed post-roll to those ranges reinstates dead air at every edit.
      const measuredStart =
        (d.quietCutVersion ?? 0) >= 4 &&
        d.quietCuts?.some(
          (c) => c.clip === clip && Math.abs(c.start - cut.start) < 0.001,
        );
      const measuredEnd =
        (d.quietCutVersion ?? 0) >= 4 &&
        d.quietCuts?.some(
          (c) => c.clip === clip && Math.abs(c.end - cut.end) < 0.001,
        );
      if (before && !measuredStart && cut.start - before.end < 0.2)
        cut.start = Math.min(
          firstRemoved?.start ?? cut.end,
          Math.max(cut.start, before.end + 0.12),
        );
      const lastRemoved = d.words.findLast(
        (w) =>
          w.clip === clip &&
          removedWord(w) &&
          w.end <= cut.end &&
          w.end > cut.start,
      );
      if (after && !measuredEnd && after.start - cut.end < 0.2)
        cut.end = Math.max(
          lastRemoved?.end ?? cut.start,
          Math.min(cut.end, after.start - 0.06),
        );
      if (cut.end > cut.start) normalized.push(cut);
    }
  }
  const safe: typeof normalized = [];
  const spoken = (clip: number, start: number, end: number) =>
    keptWords.some((w) => w.clip === clip && w.start < end && w.end > start);
  for (const cut of normalized) {
    const previous = safe.findLast((c) => c.clip === cut.clip);
    if (
      previous &&
      cut.start - previous.end < 0.1 &&
      spoken(cut.clip, previous.end, cut.start)
    )
      continue;
    const boundaryWord = d.segments.some(
      (s) =>
        s.sourceIndex === cut.clip &&
        ((cut.start > s.start &&
          cut.start - s.start < 0.1 &&
          spoken(cut.clip, s.start, cut.start)) ||
          (cut.end < s.end &&
            s.end - cut.end < 0.1 &&
            spoken(cut.clip, cut.end, s.end))),
    );
    if (!boundaryWord) safe.push(cut);
  }
  const out = applyCuts(d, safe);
  const edges: { clip: number; start: number; end: number }[] = [];
  if (d.wordAudioBounds && (d.quietCutVersion ?? 0) >= 5) {
    for (const segment of out.segments) {
      const spoken = keptWords.filter(
        (w) =>
          w.clip === segment.sourceIndex &&
          w.start < segment.end &&
          w.end > segment.start,
      );
      if (!spoken.length) continue;
      const first = d.wordAudioBounds[spoken[0].id],
        last = d.wordAudioBounds[spoken.at(-1)!.id];
      let start =
        first && Number.isFinite(first.start)
          ? Math.max(
              segment.start,
              Math.min(
                first.start,
                first.leadingSpeech
                  ? first.start
                  : spoken[0].start +
                      Math.min(0.08, (spoken[0].end - spoken[0].start) * 0.2),
              ),
            )
          : segment.start;
      let end =
        last && Number.isFinite(last.end)
          ? Math.min(
              segment.end,
              last.trailingSpeech ? last.end : Math.max(
                last.end,
                spoken.at(-1)!.end -
                  Math.min(
                    0.1,
                    (spoken.at(-1)!.end - spoken.at(-1)!.start) * 0.2,
                  ),
              ),
            )
          : segment.end;
      // The recognizer may omit real speech. Timed words do not authorize
      // trimming independently detected speech at either retained edge.
      for (const region of d.speechRegions || []) {
        if (
          region.clip !== segment.sourceIndex ||
          region.end <= segment.start ||
          region.start >= segment.end
        )
          continue;
        start = Math.min(start, Math.max(segment.start, region.start));
        end = Math.max(end, Math.min(segment.end, region.end));
      }
      if (end - start < 0.1) continue;
      if (start - segment.start > 0.02)
        edges.push({
          clip: segment.sourceIndex,
          start: segment.start,
          end: start,
        });
      if (segment.end - end > 0.02)
        edges.push({ clip: segment.sourceIndex, start: end, end: segment.end });
    }
  }
  if ((d.quietCutVersion ?? 0) < 9) {
    const legacy = edges.length ? applyCuts(out, edges) : out;
    const keep = legacy.segments.filter(
      (s) =>
        d.sources[s.sourceIndex].kind !== "video" ||
        segmentDuration(s) >= 0.3 ||
        spoken(s.sourceIndex, s.start, s.end) ||
        d.speechRegions?.some(
          (region) =>
            region.clip === s.sourceIndex &&
            region.start < s.end &&
            region.end > s.start,
        ) ||
        !d.quietCuts?.some(
          (cut) =>
            cut.clip === s.sourceIndex &&
            cut.start <= s.start + 0.001 &&
            cut.end >= s.end - 0.001,
        ),
    );
    if (keep.length) {
      const ids = new Set(keep.map((s) => s.id));
      legacy.segments = keep;
      legacy.texts = legacy.texts.filter(
        (t) => !t.anchor || t.anchor.audioSourceId || ids.has(t.anchor.segmentId),
      );
    }
    return validate(legacy);
  }

  return applyCuts(d, [...safe, ...edges], (ranges, segment) => {
    if (d.sources[segment.sourceIndex].kind !== "video") return ranges;
    const minimum = segment.speed; // One second of playback, even on retimed clips.
    const overlapping = (a: CutRange, b: CutRange) =>
      a.start < b.end && a.end > b.start;
    const sourceWords = keptWords
      .filter((word) => word.clip === segment.sourceIndex)
      .map((word) => {
        const measured = d.wordAudioBounds?.[word.id];
        return {
          ...word,
          start: measured?.leadingSpeech ? Math.max(word.start, measured.start) : word.start,
          end: measured?.trailingSpeech ? Math.min(word.end, measured.end) : word.end,
        };
      });
    const rejected = d.words.filter(
      (word) =>
        word.clip === segment.sourceIndex &&
        removedWord(word) &&
        !isNonSpeechMarker(word.text),
    );
    const speechRegions = (d.speechRegions ?? []).filter(
      (region) => region.clip === segment.sourceIndex,
    );
    const excluded = [
      ...rejected.map((word) => {
        const bounds = d.wordAudioBounds?.[word.id];
        return {
          start: Math.min(word.start, bounds?.start ?? word.start),
          end: Math.max(word.end, bounds?.end ?? word.end),
        };
      }),
      ...[...(d.quietCuts ?? []), ...labeledCuts].filter(
        (range) => range.clip === segment.sourceIndex,
      ),
    ];
    const smoothed: CutRange[] = [];
    for (const [index, range] of ranges.entries()) {
      let { start, end } = range;
      if (end - start < minimum - 1e-6) {
        const wordsInRange = sourceWords.filter((word) =>
          overlapping(word, range),
        );
        const nextRange = ranges[index + 1];
        if (nextRange && nextRange.end - nextRange.start >= minimum) {
          const following = sourceWords.filter(
            (word) =>
              word.start >= nextRange.start - 0.02 &&
              word.start < nextRange.end,
          );
          if (
            wordsInRange.length === 1 &&
            isDisposableConnector(wordsInRange[0], following)
          )
            continue;
          const previous = ranges[index - 1];
          if (
            previous &&
            !wordsInRange.length &&
            (end - start) / segment.speed <= 0.4 &&
            start - previous.end >= 0.2 &&
            nextRange.start - end >= 0.2
          ) {
            const trailing = sourceWords.findLast(
              (word) =>
                overlapping(word, previous) && previous.end - word.end <= 0.35,
            );
            // A short, untimed bridge between two jumps can be the audible
            // retry of a connector incorrectly stamped on the preceding take.
            if (trailing && isDisposableConnector(trailing, following)) continue;
          }
        }
        // A trailing detection attached to a rejected take can survive the
        // bounded edge expansion. It has no independent speech to preserve.
        const hasSpeech =
          wordsInRange.length > 0 ||
          speechRegions.some((region) => {
            if (!overlapping(region, range)) return false;
            const rejectedTail = rejected.some(
              (word) =>
                overlapping(word, region) &&
                word.end <= start &&
                start - word.end <= 0.35,
            );
            return !rejectedTail || sourceWords.some((word) => overlapping(word, region));
          });
        if (!hasSpeech) continue;
        // Recover source context without reinstating a removed word or a
        // measured noise cut. If the region cannot reach a second safely,
        // keep the speech at its original speed and boundaries.
        let left = segment.start;
        let right = segment.end;
        for (const boundary of excluded) {
          if (boundary.start < start) left = Math.max(left, Math.min(start, boundary.end));
          if (boundary.end > end) right = Math.min(right, Math.max(end, boundary.start));
        }
        // Borrow a fraction of a second from verified quiet at a source
        // ending when the final words would otherwise form a short clip.
        if (index === ranges.length - 1 && wordsInRange.length &&
            minimum - (end - start) <= 0.18 * segment.speed &&
            segment.end >= start + minimum &&
            !rejected.some((word) => word.start < start + minimum && word.end > end) &&
            !speechRegions.some((region) => region.start > end && region.start < start + minimum) &&
            d.quietCuts?.some((cut) => cut.clip === segment.sourceIndex &&
              cut.start <= end + 0.12 && cut.end >= segment.end - 0.04)) {
          right = Math.max(right, start + minimum);
        }
        if (right - left >= minimum) {
          const padding = (minimum - (end - start)) / 2;
          start = Math.max(left, Math.min(start - padding, right - minimum));
          end = start + minimum;
        }
      }
      const previous = smoothed.at(-1);
      if (previous && previous.end >= start) {
        previous.start = Math.min(previous.start, start);
        previous.end = Math.max(previous.end, end);
      } else smoothed.push({ start, end });
    }
    return smoothed;
  });
}

export function duplicate(d: Document, id: string) {
  const out = structuredClone(d),
    i = out.segments.findIndex((s) => s.id === id);
  if (i < 0) throw Error("Select a clip.");
  const copy = { ...structuredClone(out.segments[i]), id: crypto.randomUUID() };
  out.segments.splice(i + 1, 0, copy);
  for (const t of out.texts.filter((t) => t.anchor?.segmentId === id))
    out.texts.push({
      ...structuredClone(t),
      id: crypto.randomUUID(),
      anchor: { ...t.anchor!, segmentId: copy.id },
    });
  return fitTimelineLayers(out, d);
}
// Match EditorDocument.makeOverlay: move the selected source range above the anchor track.
export function makeOverlay(d: Document, id: string, time: number) {
  return makeOverlays(d, [id], time);
}
export function makeOverlays(d: Document, ids: string[], time: number) {
  const out = structuredClone(d);
  const selected = new Set(ids);
  const clips = out.segments.filter((clip) => selected.has(clip.id));
  if (!clips.length || clips.length !== selected.size || clips.length >= out.segments.length || !Number.isFinite(time))
    throw Error(
      "Keep another clip on the main track before making an overlay.",
    );
  out.segments = out.segments.filter((s) => !selected.has(s.id));
  out.texts = out.texts.filter((t) => !t.anchor || !selected.has(t.anchor.segmentId));
  const len = duration(out);
  for (const clip of clips) {
    const source = out.sources[clip.sourceIndex];
    if (!source.libraryRole) source.primaryFootage = true;
    const start = Math.max(0, Math.min(time, len - segmentDuration(clip)));
    out.overlays.push({
      id: clip.id,
      sourceIndex: clip.sourceIndex,
      audioCleanup: clip.audioCleanup,
      audioCleanupVersion: clip.audioCleanupVersion,
      sourceStart: clip.start,
      start,
      end: Math.min(len, start + segmentDuration(clip)),
      speed: clip.speed,
      volume: clip.volume,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      appearance: structuredClone(clip.appearance),
      x: 0.5,
      y: 0.5,
      width: 0.5,
      opacity: 1,
    });
  }
  return fitTimelineLayers(out, d);
}
export function planCuts(d: Document, plan: unknown) {
  const cuts = (plan as { cuts?: unknown } | null)?.cuts;
  if (!Array.isArray(cuts))
    throw Error("EditAI could not read the proposed cuts. Your original footage is saved.");
  const words = new Map(d.words.map((word) => [word.id, word]));
  return cuts.map((c) => {
    const a = words.get(c?.firstWord);
    const b = words.get(c?.lastWord);
    if (!a || !b || a.clip !== b.clip || a.start > b.start)
      throw Error("AI returned an unsafe cut.");
    return { clip: a.clip, start: a.start, end: b.end };
  });
}
export function silenceCuts(
  samples: Float32Array,
  rate: number,
  words: Word[],
  clip: number,
) {
  const bin = 0.02,
    step = Math.round(rate * bin),
    levels: number[] = [];
  for (let i = 0; i < samples.length; i += step) {
    let sum = 0;
    for (let j = i; j < Math.min(i + step, samples.length); j++)
      sum += samples[j] ** 2;
    levels.push(20 * Math.log10(Math.max(1e-8, Math.sqrt(sum / step))));
  }
  const candidates: { clip: number; start: number; end: number }[] = [];
  const anchors = words
    .filter((w) => w.clip === clip && !isNonSpeechMarker(w.text))
    .sort((a, b) => a.start - b.start);
  const sorted: { start: number; end: number }[] = [];
  for (const word of anchors) {
    const previous = sorted.at(-1);
    if (previous && word.start <= previous.end)
      previous.end = Math.max(previous.end, word.end);
    else sorted.push({ start: word.start, end: word.end });
  }
  // Relative to measured speech: works for a quiet microphone and for room
  // tone that is louder than a fixed -35dB cutoff. Timed words remain protected.
  const voice: number[] = [];
  let anchor = 0;
  for (let i = 0; i < levels.length; i++) {
    while (anchor < sorted.length && sorted[anchor].end <= i * bin) anchor++;
    if (anchor < sorted.length && sorted[anchor].start <= i * bin)
      voice.push(levels[i]);
  }
  voice.sort((a, b) => a - b);
  const speech = voice[Math.floor(voice.length * 0.65)] ?? -20;
  const threshold = Math.max(-75, Math.min(-28, speech - 14));
  for (let i = 1; i < sorted.length; i++) {
    const a = Math.ceil((sorted[i - 1].end + 0.04) / bin),
      b = Math.min(levels.length, Math.floor((sorted[i].start - 0.04) / bin));
    let first = -1;
    for (let j = a; j <= b; j++) {
      if (j < b && levels[j] < threshold) {
        if (first < 0) first = j;
      } else if (first >= 0) {
        // Keep equal, short breathing room on both sides of every quiet run.
        if ((j - first) * bin >= 0.28)
          candidates.push({
            clip,
            start: first * bin + 0.04,
            end: j * bin - 0.04,
          });
        first = -1;
      }
    }
  }
  return candidates;
}
// Keep every timed word AND independently detected speech, even when ASR omitted
// it. Only their complement is eligible for non-speech cleanup and end trimming.
export function nonSpeechCuts(
  length: number,
  words: Word[],
  speech: { start: number; end: number }[],
  clip: number,
  allowSpeechDetectionAlone = false,
) {
  if (!speech.length || (!allowSpeechDetectionAlone && !words.some((w) => w.clip === clip))) return [];
  const intervals = [
    ...words.filter((w) => w.clip === clip && !isNonSpeechMarker(w.text)),
    ...speech,
  ]
    .map((w) => ({
      start: Math.max(0, w.start - 0.06),
      end: Math.min(length, w.end + 0.06),
    }))
    .sort((a, b) => a.start - b.start);
  const cuts: { clip: number; start: number; end: number }[] = [];
  let end = 0;
  for (const next of intervals) {
    if (next.start - end >= 0.28)
      cuts.push({ clip, start: end, end: next.start });
    end = Math.max(end, next.end);
  }
  if (length - end >= 0.28) cuts.push({ clip, start: end, end: length });
  return cuts;
}

export const supportedOperations = [
  "trim",
  "removeRange",
  "delete",
  "split",
  "move",
  "duplicate",
  "speed",
  "volume",
  "canvas",
  "framing",
  "filter",
  "adjustment",
  "opacity",
  "crop",
  "resetCrop",
  "resetAppearance",
  "addText",
  "updateText",
  "removeText",
  "retimeText",
  "captionSize",
  "captionPosition",
  "captionStyle",
  "addClip",
  "addOverlay",
  "addAudio",
  "makeOverlay",
  "overlayLayout",
  "audioSettings",
  "speedRange",
  "zoomRange",
];
function patchTextStyle(t: TextLayer, v: any) {
  const color = (c: any) =>
    "#" +
    [c.red, c.green, c.blue]
      .map((n) =>
        Math.round(Math.min(1, Math.max(0, n)) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  if (v.size != null) t.size = v.size;
  if (v.horizontalPosition != null) t.x = v.horizontalPosition;
  if (v.verticalPosition != null) t.y = v.verticalPosition;
  if (v.textColor) t.color = color(v.textColor);
  if (v.outline) t.outline = v.outline !== "none";
  if (v.background)
    t.background = v.background === "none" ? "transparent" : v.background;
  if (v.animationIn) t.animation = v.animationIn;
  if (v.font) {
    const font = evaTextFont(v.font);
    if (!font) throw Error("This font is not available.");
    t.font = font;
  }
  const fields: Record<string, string> = {
    fontWeight: "fontWeight",
    italic: "italic",
    outlineWidth: "outlineWidth",
    textBoxWidth: "boxWidth",
    alignment: "alignment",
    letterSpacing: "letterSpacing",
    lineSpacing: "lineSpacing",
    textOpacity: "opacity",
    shadowOpacity: "shadowOpacity",
    shadowBlur: "shadowBlur",
    shadowOffset: "shadowOffset",
    backgroundOpacity: "backgroundOpacity",
    backgroundPadding: "backgroundPadding",
    backgroundRadius: "backgroundRadius",
    backgroundFit: "backgroundFit",
    wordHighlightScale: "wordHighlightScale",
    animationOut: "animationOut",
    animationDuration: "animationDuration",
  };
  for (const [from, to] of Object.entries(fields))
    if (v[from] != null) (t as any)[to] = v[from];
  if (v.outlineColor) t.outlineColor = color(v.outlineColor);
  else if (v.outline && v.outline !== "automatic" && v.outline !== "none")
    t.outlineColor = v.outline;
  if (v.backgroundColor) t.background = color(v.backgroundColor);
  if (v.wordHighlightColor) t.wordHighlightColor = color(v.wordHighlightColor);
  if (v.wordHighlightBackground) t.wordHighlightBackground = color(v.wordHighlightBackground);
  if (v.shadowColor) t.shadowColor = color(v.shadowColor);
}

export function applyCaptionStyleCycle(d: Document, styles: unknown): Document {
  if (styles == null || (Array.isArray(styles) && !styles.length)) return d;
  if (
    d.captionFormat !== "single" ||
    !Array.isArray(styles) ||
    styles.length < 2 ||
    styles.length > 8 ||
    styles.some(
      (style) => !style || typeof style !== "object" || Array.isArray(style),
    )
  )
    throw Error("Eva’s caption style sequence could not be applied.");

  const out = structuredClone(d);
  const speech = out.texts
    .filter((layer) => layer.anchor || layer.kind === "caption")
    .map((layer) => ({ layer, timing: textTiming(out, layer) }))
    .filter(({ timing }) => timing.end > timing.start)
    .sort((a, b) => a.timing.start - b.timing.start);
  speech.forEach(({ layer }, index) =>
    patchTextStyle(layer, styles[index % styles.length]),
  );
  return validate(out);
}

export function applyOperations(
  d: Document,
  ops: any[],
  fitReferenceBox?: (layer: TextLayer, box: ReferenceBox, doc: Document) => TextLayer,
) {
  let out = structuredClone(d);
  for (const op of ops) {
    const caption = out.texts.find((t) => t.id === op.target);
    const textKinds = [
      "updateText",
      "removeText",
      "retimeText",
      "captionSize",
      "captionPosition",
      "captionStyle",
    ];
    if (caption && op.kind === "delete") {
      out.texts = out.texts.filter((t) => t.id !== caption.id);
      continue;
    }
    if (caption && op.kind === "split") {
      const timing = textTiming(out, caption),
        at = op.value;
      if (
        !Number.isFinite(at) ||
        at <= timing.start + 0.05 ||
        at >= timing.end - 0.05
      )
        throw Error("Unsafe text split.");
      const right = {
        ...structuredClone(caption),
        id: crypto.randomUUID(),
        start: at,
        end: timing.end,
      };
      right.kind ??= right.anchor ? "caption" : "text";
      delete right.anchor;
      Object.assign(caption, { start: timing.start, end: at });
      caption.kind ??= caption.anchor ? "caption" : "text";
      delete caption.anchor;
      out.texts.push(right);
      continue;
    }
    if (caption && !textKinds.includes(op.kind))
      throw Error("This operation is not supported for text.");
    if (op.target && textKinds.includes(op.kind) && !caption)
      throw Error("Select a text layer.");
    const overlay = out.overlays.find((x) => x.id === op.target);
    const audio = out.audio.find((x) => x.id === op.target);
    const mediaLayer = overlay || audio;
    if (
      mediaLayer &&
      [
        "trim",
        "speed",
        "volume",
        "move",
        "delete",
        "split",
        "duplicate",
        "overlayLayout",
        "audioSettings",
      ].includes(op.kind)
    ) {
      const speed = mediaLayer.speed ?? 1;
      const len = mediaLayer.end - mediaLayer.start;
      switch (op.kind) {
        case "trim": {
          const end = op.end ?? mediaLayer.sourceStart + len * speed;
          mediaLayer.sourceStart = op.start ?? mediaLayer.sourceStart;
          mediaLayer.end =
            mediaLayer.start + (end - mediaLayer.sourceStart) / speed;
          break;
        }
        case "speed":
          mediaLayer.speed = op.value;
          mediaLayer.end = mediaLayer.start + (len * speed) / op.value;
          break;
        case "volume":
          mediaLayer.volume = op.value;
          break;
        case "move":
          mediaLayer.start = op.value;
          mediaLayer.end = op.value + len;
          break;
        case "delete":
          out.overlays = out.overlays.filter((x) => x.id !== op.target);
          out.audio = out.audio.filter((x) => x.id !== op.target);
          break;
        case "duplicate":
        case "split": {
          const copy = {
            ...structuredClone(mediaLayer),
            id: crypto.randomUUID(),
          };
          if (op.kind === "split") {
            const at =
              mediaLayer.start + (op.value - mediaLayer.sourceStart) / speed;
            if (
              !Number.isFinite(at) ||
              at <= mediaLayer.start + 0.05 ||
              at >= mediaLayer.end - 0.05
            )
              throw Error("Unsafe layer split.");
            copy.sourceStart = op.value;
            copy.start = at;
            mediaLayer.end = at;
            splitEffects(mediaLayer, copy);
          } else {
            copy.start =
              op.media?.time ?? (overlay ? mediaLayer.start : mediaLayer.end);
            copy.end = copy.start + len;
          }
          if (overlay) out.overlays.push(copy as Overlay);
          else out.audio.push(copy as AudioLayer);
          break;
        }
        case "overlayLayout":
          if (!overlay || !op.media) throw Error("Select an overlay.");
          overlay.x = op.media.centerX ?? overlay.x;
          overlay.y = op.media.centerY ?? overlay.y;
          overlay.width = op.media.width ?? overlay.width;
          overlay.start = op.media.time ?? overlay.start;
          overlay.end = overlay.start + len;
          break;
        case "audioSettings":
          if (!audio || !op.media) throw Error("Select an audio clip.");
          audio.lane = op.media.lane ?? audio.lane;
          audio.fadeIn = op.media.fadeIn ?? audio.fadeIn;
          audio.fadeOut = op.media.fadeOut ?? audio.fadeOut;
          if (op.media.isMuted != null) audio.muted = op.media.isMuted;
          audio.start = op.media.time ?? audio.start;
          audio.end = audio.start + len;
          break;
      }
      continue;
    }
    if (op.kind === "makeOverlay") {
      out = makeOverlay(out, op.target, op.media?.time);
      continue;
    }
    if (["addClip", "addOverlay", "addAudio"].includes(op.kind)) {
      const index = op.media?.source;
      const source = out.sources[index];
      if (!source || (op.kind !== "addAudio" && source.kind === "audio"))
        throw Error("Choose media from the source library.");
      const start = op.start,
        end = op.end;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end - start < 0.1 ||
        end > source.duration
      )
        throw Error("Unsafe media range.");
      if (op.kind === "addClip") {
        const at = op.value ?? out.segments.length;
        if (!Number.isInteger(at) || at < 0 || at > out.segments.length)
          throw Error("Invalid clip position.");
        out.segments.splice(at, 0, {
          ...newSegment(index, end),
          start,
          volume: op.media?.isMuted ? 0 : 1,
        });
      } else {
        const time = op.media?.time;
        if (!Number.isFinite(time) || time < 0)
          throw Error("Invalid layer position.");
        const speed = 1;
        const common = {
          id: crypto.randomUUID(),
          sourceIndex: index,
          sourceStart: start,
          speed,
          start: time,
          end: Math.min(duration(out), time + (end - start) / speed),
        };
        if (op.kind === "addAudio") {
          const lane =
            op.media?.lane ??
            Array.from({ length: LANE_LIMITS.audio }, (_, i) => i).find(
              (l) =>
                !out.audio.some(
                  (x) =>
                    x.lane === l &&
                    x.start < common.end &&
                    x.end > common.start,
                ),
            );
          if (lane == null) throw Error("Audio lanes are occupied.");
          out.audio.push({
            ...common,
            lane,
            volume: 1,
            muted: op.media?.isMuted ?? false,
            fadeIn: op.media?.fadeIn ?? 0,
            fadeOut: op.media?.fadeOut ?? 0,
          });
        } else
          out.overlays.push({
            ...common,
            x: op.media?.centerX ?? 0.5,
            y: op.media?.centerY ?? 0.5,
            width: op.media?.width ?? 0.5,
            opacity: 1,
            volume: op.media?.isMuted ? 0 : 1,
            appearance: appearance(),
          });
      }
      continue;
    }
    const overlayTarget: Segment | undefined = overlay
      ? {
          ...newSegment(
            overlay.sourceIndex,
            overlay.sourceStart +
              (overlay.end - overlay.start) * (overlay.speed ?? 1),
          ),
          id: overlay.id,
          start: overlay.sourceStart,
          appearance: overlay.appearance ?? appearance(),
        }
      : undefined;
    if (audio) throw Error("This operation is not supported for audio.");
    if (
      overlay &&
      ![
        "filter",
        "adjustment",
        "opacity",
        "crop",
        "resetCrop",
        "resetAppearance",
      ].includes(op.kind)
    )
      throw Error("This operation is not supported for overlays.");
    const targets = op.target
      ? [
          ...out.segments.filter((s) => s.id === op.target),
          ...(overlayTarget ? [overlayTarget] : []),
        ]
      : out.segments;
    const texts = op.target
      ? out.texts.filter((t) => t.id === op.target)
      : out.texts.filter(
          (t) =>
            op.scope === "all" ||
            (op.scope === "captions"
              ? t.kind === "caption" || !!t.anchor
              : t.kind !== "caption" && !t.anchor),
        );
    if (
      op.target &&
      !out.segments.some((s) => s.id === op.target) &&
      !out.texts.some((t) => t.id === op.target) &&
      !mediaLayer
    )
      throw Error(
        "AI referred to a layer that does not exist. Your project was kept.",
      );
    switch (op.kind) {
      case "trim":
        for (const s of targets) {
          s.start = op.start ?? s.start;
          s.end = op.end ?? s.end;
        }
        break;
      case "removeRange": {
        const s = targets[0];
        if (
          !s ||
          !Number.isFinite(op.start) ||
          !Number.isFinite(op.end) ||
          op.start < s.start ||
          op.end > s.end ||
          op.end <= op.start
        )
          throw Error("Unsafe removal range.");
        const parts = [
          { start: s.start, end: op.start },
          { start: op.end, end: s.end },
        ]
          .filter((p) => p.end - p.start >= 0.1)
          .map((p, j) => ({
            ...structuredClone(s),
            ...p,
            id: j ? crypto.randomUUID() : s.id,
          }));
        const anchored = out.texts.filter((t) => t.anchor?.segmentId === s.id);
        out.texts = out.texts.filter((t) => t.anchor?.segmentId !== s.id);
        for (const part of parts)
          for (const t of anchored) {
            const start = Math.max(t.anchor!.start, part.start),
              end = Math.min(t.anchor!.end, part.end);
            if (end > start)
              out.texts.push({
                ...t,
                id: crypto.randomUUID(),
                anchor: { segmentId: part.id, start, end },
              });
          }
        out.segments.splice(out.segments.indexOf(s), 1, ...parts);
        break;
      }
      case "delete":
        out.segments = out.segments.filter((s) => s.id !== op.target);
        break;
      case "split":
        if (targets[0]) out = split(out, targets[0].id, op.value);
        break;
      case "move":
        if (targets[0]) {
          const s = targets[0];
          out.segments.splice(out.segments.indexOf(s), 1);
          out.segments.splice(
            Math.max(0, Math.min(out.segments.length, Math.round(op.value))),
            0,
            s,
          );
        }
        break;
      case "duplicate":
        if (targets[0]) out = duplicate(out, targets[0].id);
        break;
      case "speedRange":
      case "zoomRange": {
        const original = out.segments.find((s) => s.id === op.target);
        if (
          !original ||
          !Number.isFinite(op.start) ||
          !Number.isFinite(op.end) ||
          op.start < original.start ||
          op.end > original.end ||
          op.end - op.start < 0.1 ||
          !Number.isFinite(op.value) ||
          op.value < (op.kind === "zoomRange" ? 1 : 0.25) ||
          op.value > (op.kind === "zoomRange" ? 2.5 : 4) ||
          (op.kind === "zoomRange" &&
            !["in", "out", "pulse", "hold"].includes(op.text))
        )
          throw Error("Unsafe source effect range.");
        const originalStart = original.start;
        // End first leaves the original ID on the left. The middle ID is resolved
        // here atomically, never supplied/guessed by the model.
        if (op.end < original.end) out = split(out, original.id, op.end);
        if (op.start > originalStart) out = split(out, original.id, op.start);
        const middle = out.segments.find(
          (s) =>
            s.sourceIndex === original.sourceIndex &&
            s.start === op.start &&
            s.end === op.end &&
            (s.id === original.id ||
              out.segments.indexOf(s) ===
                out.segments.findIndex((s) => s.id === original.id) + 1),
        );
        if (!middle) throw Error("Unsafe speed range.");
        if (op.kind === "zoomRange")
          middle.appearance.cameraZoom = {
            start: op.start,
            end: op.end,
            scale: op.value,
            mode: op.text,
          };
        else middle.speed = op.value;
        break;
      }
      case "speed":
        for (const s of targets) s.speed = op.value;
        break;
      case "volume":
        for (const s of targets) s.volume = op.value;
        break;
      case "canvas": {
        const map: Record<string, Document["canvas"]> = {
          original: "original",
          portrait: "9:16",
          landscape: "16:9",
          square: "1:1",
        };
        if (!map[op.text]) throw Error("Unsupported canvas.");
        out.canvas = map[op.text];
        break;
      }
      case "framing":
        if (!["fit", "fill"].includes(op.text))
          throw Error("Unsupported framing.");
        out.framing = op.text;
        break;
      case "filter":
        if (!filters.includes(op.text)) throw Error("Unknown filter.");
        for (const s of targets) s.appearance.filter = op.text;
        break;
      case "adjustment": {
        const map: Record<string, string> = {
          Brightness: "brightness",
          Contrast: "contrast",
          Saturation: "saturation",
        };
        const allowed = [
          "Exposure",
          "Brilliance",
          "Highlights",
          "Shadows",
          "Black point",
          "Vibrance",
          "Warmth",
          "Tint",
          "Sharpness",
          "Definition",
          "Vintage",
          "Fade",
          "Vignette",
        ];
        if (!map[op.text] && !allowed.includes(op.text))
          throw Error("Unknown adjustment.");
        for (const s of targets) {
          if (map[op.text])
            (s.appearance as any)[map[op.text]] =
              op.value + (["Contrast", "Saturation"].includes(op.text) ? 1 : 0);
          else {
            s.appearance.adjustments ??= {};
            s.appearance.adjustments[op.text] = op.value;
          }
        }
        break;
      }
      case "opacity":
        for (const s of targets) s.appearance.opacity = op.value;
        break;
      case "resetAppearance":
        for (const s of targets) {
          const old = s.appearance;
          s.appearance = {
            ...appearance(),
            opacity: old.opacity,
            crop: old.crop,
            rotation: old.rotation,
            flipX: old.flipX,
            flipY: old.flipY,
            animationIn: old.animationIn,
            animationOut: old.animationOut,
            animationDuration: old.animationDuration,
            cameraZoom: old.cameraZoom,
          };
        }
        break;
      case "crop":
        for (const s of targets) {
          for (const k of ["x", "y", "width", "height"])
            if (op.crop?.[k] != null)
              (s.appearance.crop as any)[k] = op.crop[k];
          if (op.crop?.quarterTurns != null)
            s.appearance.rotation = op.crop.quarterTurns;
          if (op.crop?.flipHorizontal != null)
            s.appearance.flipX = op.crop.flipHorizontal;
          if (op.crop?.flipVertical != null)
            s.appearance.flipY = op.crop.flipVertical;
        }
        break;
      case "resetCrop":
        if (overlay) overlay.rotation = 0;
        for (const s of targets) {
          delete s.appearance.cameraZoom;
          s.appearance.crop = { x: 0, y: 0, width: 1, height: 1 };
          s.appearance.rotation = 0;
          s.appearance.flipX = false;
          s.appearance.flipY = false;
        }
        break;
      case "addText": {
        const layer: TextLayer = {
          kind: "text",
          id: crypto.randomUUID(),
          text: op.text,
          start: op.start ?? 0,
          end: op.end ?? duration(out),
          x: 0.5,
          y: 0.5,
          size: 0.055,
          color: "#ffffff",
          background: "transparent",
          ...DEFAULT_TEXT_STYLE,
          animation: "none",
        };
        if (op.style) patchTextStyle(layer, op.style);
        if (op.referenceBox && fitReferenceBox) {
          layer.end = Math.min(layer.end, duration(out));
          if (layer.start >= layer.end) break;
          out.texts.push(fitReferenceBox(layer, op.referenceBox, out));
        } else out.texts.push(layer);
        break;
      }
      case "updateText":
        for (const t of texts) t.text = op.text;
        break;
      case "removeText":
        out.texts = out.texts.filter((t) => !texts.includes(t));
        break;
      case "retimeText":
        for (const t of texts) {
          t.start = op.start;
          t.end = op.end;
          t.kind ??= t.anchor ? "caption" : "text";
          delete t.anchor;
        }
        break;
      case "captionSize":
        for (const t of texts) t.size = op.value;
        break;
      case "captionPosition":
        for (const t of texts) t.y = op.value;
        break;
      case "captionStyle":
        for (const t of texts) {
          patchTextStyle(t, op.style || {});
          if (caption?.id === t.id && op.referenceBox && fitReferenceBox) {
            Object.assign(t, fitReferenceBox(t, op.referenceBox, out));
          }
        }
        break;
      default:
        throw Error(
          `This editor cannot safely apply ${op.kind}. Your timeline was kept.`,
        );
    }
    if (overlay && overlayTarget) overlay.appearance = overlayTarget.appearance;
  }
  return fitTimelineLayers(out, d);
}
