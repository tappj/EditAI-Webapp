import { splitEffects } from "./motion.ts";
import { assignLanes, LANE_LIMITS } from "./lanes.ts";
import {
  duration,
  atTime,
  fitTimelineLayers,
  duplicate,
  split,
  segmentDuration,
  textTiming,
  validate,
  type Document,
} from "./model.ts";
export type Track = "segments" | "texts" | "overlays" | "audio";
export type TimelineSelection = { track: Track; id: string };
const tracks: Track[] = ["segments", "overlays", "texts", "audio"];

export function timelineSelection(d: Document, ids: ReadonlySet<string>): TimelineSelection[] {
  return tracks.flatMap((track) => d[track].filter((item) => ids.has(item.id))
    .map(({ id }) => ({ track, id })));
}

export function selectionTiming(d: Document, { track, id }: TimelineSelection) {
  if (track === "segments") {
    let start = 0;
    for (const clip of d.segments) {
      const end = start + segmentDuration(clip);
      if (clip.id === id) return { start, end };
      start = end;
    }
  } else if (track === "texts") {
    const text = d.texts.find((item) => item.id === id);
    if (text) return textTiming(d, text);
  } else {
    const item = d[track].find((item) => item.id === id);
    if (item) return item;
  }
  throw Error("Select an item on the timeline.");
}

export function canDeleteSelection(d: Document, items: TimelineSelection[]) {
  return items.length > 0 && items.filter(({ track }) => track === "segments").length < d.segments.length;
}

export function deleteTimelineSelection(d: Document, items: TimelineSelection[]) {
  if (!canDeleteSelection(d, items)) throw Error("Keep at least one clip on the main track.");
  const next = structuredClone(d);
  const ids = new Set(items.map(({ id }) => id));
  for (const track of tracks) {
    for (let i = next[track].length - 1; i >= 0; i--)
      if (ids.has(next[track][i].id)) next[track].splice(i, 1);
  }
  return fitLayers(next, d);
}

export function canSplitSelection(d: Document, items: TimelineSelection[], time: number) {
  return items.length > 0 && items.every((item) => {
    const { start, end } = selectionTiming(d, item);
    const clip = item.track === "segments" && d.segments.find(({ id }) => id === item.id);
    const margin = clip ? 0.1 / clip.speed : 0.05;
    return time > start + margin && time < end - margin;
  });
}

export function gestureTimelineSelection(base: Document, items: TimelineSelection[], mode: "start" | "end" | "move", delta: number) {
  if (mode !== "move") {
    const ordered = [...items.filter(({ track }) => track !== "segments"), ...items.filter(({ track }) => track === "segments")];
    return ordered.reduce((next, { track, id }) => gestureEdit(next, track, id, mode, delta), base);
  }
  const next = structuredClone(base);
  const mains = new Set(items.filter(({ track }) => track === "segments").map(({ id }) => id));
  const layers = items.filter((item) => item.track !== "segments" &&
    !mains.has(atTime(base, selectionTiming(base, item).start)?.segment.id ?? ""));
  const timings = layers.map((item) => selectionTiming(base, item));
  const limit = duration(base);
  const offset = timings.length
    ? clamp(delta, -Math.min(...timings.map(({ start }) => start)), limit - Math.max(...timings.map(({ end }) => end)))
    : delta;
  if (!offset) return base;

  if (mains.size) {
    const pivot = items.find(({ track }) => track === "segments")!;
    const { start, end } = selectionTiming(base, pivot);
    const center = (start + end) / 2;
    let cursor = 0;
    const centers = base.segments.flatMap((clip) => {
      const length = segmentDuration(clip);
      const center = cursor + length / 2;
      cursor += length;
      return mains.has(clip.id) ? [] : [center];
    });
    const rank = (position: number) => centers.filter((center) => center < position).length;
    const index = rank(center + offset);
    if (index !== rank(center)) {
      const selected = next.segments.filter(({ id }) => mains.has(id));
      next.segments = next.segments.filter(({ id }) => !mains.has(id));
      next.segments.splice(index, 0, ...selected);
    }
  }

  for (const [i, { track, id }] of layers.entries()) {
    const layer = next[track].find((item) => item.id === id)!;
    layer.start = timings[i].start + offset;
    layer.end = timings[i].end + offset;
    if (track === "texts") {
      const text = layer as Document["texts"][number];
      text.kind ??= text.anchor ? "caption" : "text";
      delete text.anchor;
    }
  }
  return fitLayers(next, base);
}

export function editTimelineSelection(d: Document, items: TimelineSelection[], action: "split" | "duplicate", time: number) {
  return items.reduce((next, { track, id }) => {
    if (track !== "segments") return layerAction(next, track, id, action, time, items.length > 1);
    if (action === "duplicate") return duplicate(next, id);
    const clip = next.segments.find((item) => item.id === id)!;
    const { start } = selectionTiming(d, { track, id });
    return split(next, id, clip.start + (time - start) * clip.speed);
  }, d);
}

const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
export const fitLayers = fitTimelineLayers;
export function gestureEdit(
  base: Document,
  track: Track,
  id: string,
  mode: "start" | "end" | "move",
  delta: number,
  pushThrough = false,
) {
  const d = structuredClone(base);
  if (!Number.isFinite(delta)) throw Error("Invalid timeline movement.");
  if (track === "segments") {
    const s = d.segments.find((s) => s.id === id);
    if (!s) throw Error("Select a clip.");
    if (mode === "start")
      s.start = clamp(s.start + delta * s.speed, 0, s.end - 0.1);
    else if (mode === "end")
      s.end = clamp(
        s.end + delta * s.speed,
        s.start + 0.1,
        d.sources[s.sourceIndex].duration,
      );
    else {
      const i = d.segments.indexOf(s);
      const center =
        d.segments.slice(0, i).reduce((n, x) => n + segmentDuration(x), 0) +
        segmentDuration(s) / 2 +
        delta;
      d.segments.splice(i, 1);
      let offset = 0,
        target = 0;
      for (const other of d.segments) {
        if (center < offset + segmentDuration(other) / 2) break;
        offset += segmentDuration(other);
        target++;
      }
      d.segments.splice(target, 0, s);
    }
    return fitLayers(d, base);
  }
  const layer = d[track].find((x) => x.id === id);
  if (!layer) throw Error("Select a layer.");
  if (track === "texts") {
    const t = d.texts.find((x) => x.id === id)!;
    Object.assign(t, textTiming(base, t));
    t.kind ??= t.anchor ? "caption" : "text";
    delete t.anchor;
  }
  const len = layer.end - layer.start;
  const source =
    "sourceIndex" in layer ? d.sources[layer.sourceIndex] : undefined;
  const sourceStart = "sourceStart" in layer ? layer.sourceStart : 0;
  const sourceAvailable =
    source && source.kind !== "image"
      ? (source.duration - sourceStart) /
        ("speed" in layer ? layer.speed || 1 : 1)
      : Infinity;
  let left = 0,
    right = duration(d);
  const selectedText =
    track === "texts" ? base.texts.find((t) => t.id === id) : undefined;
  const caption =
    selectedText && (selectedText.kind === "caption" || !!selectedText.anchor);
  const timings = base[track]
    .filter(
      (x) =>
        track !== "texts" ||
        ((x as Document["texts"][number]).kind === "caption" ||
          !!(x as Document["texts"][number]).anchor) === caption,
    )
    .map((x) => ({
      ...x,
      ...(track === "texts"
        ? textTiming(base, x as Document["texts"][number])
        : {}),
    }));
  const laneMap = assignLanes(timings, LANE_LIMITS[track]);
  const originalLane = laneMap.get(id)!;
  layer.lane = originalLane;
  for (const x of timings.filter(
    (x) => x.id !== id && laneMap.get(x.id) === originalLane,
  )) {
    if (x.end <= layer.start) left = Math.max(left, x.end);
    if (x.start >= layer.end) right = Math.min(right, x.start);
  }
  if (pushThrough) {
    const desired =
      mode === "move"
        ? clamp(layer.start + delta, 0, duration(d) - len)
        : mode === "start"
          ? clamp(
              layer.start + delta,
              Math.max(
                0,
                layer.start -
                  sourceStart / ("speed" in layer ? layer.speed || 1 : 1),
              ),
              layer.end - 0.05,
            )
          : layer.start;
    const desiredEnd =
      mode === "move"
        ? desired + len
        : mode === "end"
          ? clamp(
              layer.end + delta,
              layer.start + 0.05,
              Math.min(duration(d), layer.start + sourceAvailable),
            )
          : layer.end;
    const otherLane = Array.from(
      { length: LANE_LIMITS[track] },
      (_, i) => i,
    ).find(
      (lane) =>
        !timings.some(
          (x) =>
            x.id !== id &&
            laneMap.get(x.id) === lane &&
            desired < x.end &&
            desiredEnd > x.start,
        ),
    );
    if (otherLane != null) {
      layer.lane = otherLane;
      left = 0;
      right = duration(d);
    }
  }
  if (mode === "move") {
    layer.start = clamp(layer.start + delta, left, right - len);
    layer.end = layer.start + len;
  } else if (mode === "start") {
    const start = clamp(
      layer.start + delta,
      Math.max(
        left,
        layer.start - sourceStart / ("speed" in layer ? layer.speed || 1 : 1),
      ),
      layer.end - 0.05,
    );
    if ("sourceStart" in layer)
      layer.sourceStart +=
        (start - layer.start) * ("speed" in layer ? layer.speed || 1 : 1);
    layer.start = start;
  } else
    layer.end = clamp(
      layer.end + delta,
      layer.start + 0.05,
      Math.min(right, layer.start + sourceAvailable),
    );
  return validate(d);
}

export function layerAction(
  base: Document,
  track: Exclude<Track, "segments">,
  id: string,
  action: "split" | "duplicate" | "delete",
  playhead: number,
  allowAdjacentAudioLane = false,
) {
  const d = structuredClone(base);
  const items = d[track];
  const layer = items.find((x) => x.id === id);
  if (!layer) throw Error("Select a layer.");
  if (action === "delete") {
    items.splice(
      items.findIndex((x) => x.id === id),
      1,
    );
    if (track === "audio")
      d.texts = d.texts.filter((text) => text.anchor?.segmentId !== id || !text.anchor.audioSourceId);
    return validate(d);
  }
  if (track === "texts") {
    const t = d.texts.find((x) => x.id === id)!;
    Object.assign(t, textTiming(base, t));
    delete t.anchor;
  }
  const copy = { ...structuredClone(layer), id: crypto.randomUUID() };
  if (action === "split") {
    if (playhead <= layer.start + 0.05 || playhead >= layer.end - 0.05)
      throw Error("Place the playhead inside the selected layer.");
    copy.start = playhead;
    if ("sourceStart" in copy)
      copy.sourceStart +=
        (playhead - layer.start) * ("speed" in layer ? layer.speed || 1 : 1);
    layer.end = playhead;
    if ("sourceStart" in layer && "sourceStart" in copy)
      splitEffects(layer, copy);
  } else {
    const length = layer.end - layer.start;
    copy.start = layer.end;
    copy.end = Math.min(duration(d), copy.start + length);
    if (copy.end - copy.start < 0.05)
      throw Error(
        "There is no room after this layer. Shorten or move it first.",
      );
  }
  // Each union member keeps its original track shape.
  if (track === "texts") d.texts.push(copy as Document["texts"][number]);
  else if (track === "overlays")
    d.overlays.push(copy as Document["overlays"][number]);
  else {
    const audio = copy as Document["audio"][number];
    const free = (lane: number) => !d.audio.some((item) =>
      item.lane === lane && item.start < audio.end && item.end > audio.start);
    if (action === "duplicate" && allowAdjacentAudioLane && !free(audio.lane)) {
      const lane = Array.from({ length: LANE_LIMITS.audio }, (_, index) => index).find(free);
      if (lane === undefined) throw Error("All audio tracks are occupied here.");
      audio.lane = lane;
    }
    d.audio.push(audio);
    const linked = d.texts.filter((text) => text.anchor?.audioSourceId && text.anchor.segmentId === id);
    for (const text of linked) {
      const anchor = text.anchor!;
      if (action === "split" && anchor.end <= audio.sourceStart) continue;
      d.texts.push({ ...text, id: crypto.randomUUID(), anchor: {
        ...anchor, segmentId: audio.id, start: Math.max(anchor.start, audio.sourceStart),
      } });
    }
    return fitLayers(d);
  }
  return validate(d);
}
