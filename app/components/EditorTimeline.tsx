"use client";
import { t as uiText } from "@/lib/editor/i18n";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { assignLanes, LANE_LIMITS } from "@/lib/editor/lanes";
import { createPortal } from "react-dom";
import { insertionIndex, type MediaDrop } from "@/lib/editor/placement";
import { Film, Layers, Maximize2, Minus, Music, Plus, Subtitles } from "lucide-react";
import {
  duration,
  segmentDuration,
  textTiming,
  type Document,
} from "@/lib/editor/model";
import { snapTimelineDelta } from "@/lib/editor/snapping";
import { gestureEdit, gestureTimelineSelection, timelineSelection, type TimelineSelection, type Track } from "@/lib/editor/timeline";

import { IconButton } from "./ui";
import { TimelineItem } from "./TimelineItem";
import { ClipFrames } from "./ClipFrames";
const TRACK_HEADER = 112;
const END_SPACE = 54;
const MAX_ZOOM = 160;
type SelectionPoint = { x: number; y: number };
type SelectionBox = { left: number; top: number; width: number; height: number };
type Marquee = {
  origin: SelectionPoint;
  started: boolean;
  additive: boolean;
  item?: { track: Track; id: string };
  items?: { id: string; left: number; right: number; top: number; bottom: number }[];
};
function captionTracks(doc: Document) {
  const items = doc.texts
    .map((t) => ({ ...t, ...textTiming(doc, t) }))
    .filter((t) => t.start >= 0 && t.start < duration(doc) && t.end > t.start);
  return [true, false].flatMap((captions) => {
    const group = items.filter(
      (t) => (t.kind === "caption" || !!t.anchor) === captions,
    );
    const lanes = assignLanes(group, 7);
    return Array.from({ length: 7 }, (_, i) => ({
      name: captions ? "Auto captions" : "Text",
      lane: i,
      items: group.filter((t) => lanes.get(t.id) === i),
    })).filter((row) => row.items.length);
  });
}
const stamp = (s: number) =>
  `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
type Props = {
  urls: Record<string, string>;
  doc: Document;
  playhead: number;
  selected: string;
  highlighted: ReadonlySet<string>;
  onSeek: (time: number) => void;
  onSelect: (track: Track, id: string, selection?: "toggle" | "range") => void;
  onDeselect: () => void;
  onSelectItems: (ids: Iterable<string>) => void;
  onChange: (doc: Document) => void;
  onAdd: () => void;
  onAddAudio: () => void;
  playing: boolean;
  getPlaybackTime: () => number;
  revealItemId?: string;
  onSourceDrop: (id: string, drop: MediaDrop) => void;
  onFilesDrop: (files: File[], drop: MediaDrop) => void;
  onAddText: () => void;
  onError: (error: unknown) => void;
};
export function EditorTimeline({
  urls,
  doc,
  playhead,
  selected,
  highlighted,
  onSeek,
  onSelect,
  onDeselect,
  onSelectItems,
  onChange,
  onAdd,
  onAddAudio,
  playing,
  getPlaybackTime,
  revealItemId,
  onSourceDrop,
  onFilesDrop,
  onAddText,
  onError,
}: Props) {
  const [zoom, setZoom] = useState(48);
  const zoomRef = useRef(zoom);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [marqueePreview, setMarqueePreview] = useState<{ box: SelectionBox; ids: Set<string> } | null>(null);
  const marquee = useRef<Marquee | null>(null);
  const [draft, setDraft] = useState<Document | null>(null);
  const [trimPreview, setTrimPreview] = useState<{
    base: Document;
    id: string;
  } | null>(null);
  const [dragView, setDragView] = useState<{
    id: string;
    track: Track;
    x: number;
    y: number;
    width: number;
    height: number;
    marker: number;
    valid: boolean;
    rowTop: number;
    rowHeight: number;
  } | null>(null);
  const [dropView, setDropView] = useState<
    (MediaDrop & { rowTop: number; rowHeight: number; valid: boolean }) | null
  >(null);
  const cursor = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    base: Document;
    track: Track;
    id: string;
    mode: "start" | "end" | "move";
    group?: TimelineSelection[];
    x: number;
    y: number;
    width: number;
    height: number;
    offset: number;
    scroll: number;
    latest: Document | null;
  } | null>(null);
  useEffect(() => {
    const cancel = () => {
      if (marquee.current) {
        marquee.current = null;
        setMarqueePreview(null);
      }
      if (!gesture.current) return;
      gesture.current = null;
      setDraft(null);
      setTrimPreview(null);
      setDragView(null);
    };
    const key = (event: KeyboardEvent) => {
      if (["Delete", "Backspace", "Escape"].includes(event.key)) cancel();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  const shown = draft || doc,
    total = duration(draft && trimPreview ? trimPreview.base : shown);
  const textTracks = useMemo(() => captionTracks(shown), [shown]);
  const overlayLanes = useMemo(
    () => assignLanes(shown.overlays, 7),
    [shown.overlays],
  );
  const availableWidth = Math.max(1, viewportWidth - TRACK_HEADER - END_SPACE);
  const fitZoom = Math.min(MAX_ZOOM, availableWidth / Math.max(total, 0.1));
  const minZoom = viewportWidth ? Math.min(8, fitZoom) : 8;
  const zoomFrame = useRef(0);
  const firstDuration = useRef(duration(doc));
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    let initialized = false;
    const observer = new ResizeObserver(() => {
      setViewportWidth(el.clientWidth);
      if (!initialized && el.clientWidth > TRACK_HEADER + END_SPACE) {
        initialized = true;
        const next = Math.min(MAX_ZOOM, Math.max(8,
          (el.clientWidth - TRACK_HEADER - END_SPACE) / Math.max(firstDuration.current, 0.1),
        ));
        zoomRef.current = next;
        setZoom(next);
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(zoomFrame.current);
    };
  }, []);

  const zoomAt = useCallback((target: number, clientX?: number) => {
    const el = viewport.current;
    if (!el) return;
    const old = zoomRef.current;
    const next = Math.min(MAX_ZOOM, Math.max(minZoom, target));
    const localX = clientX === undefined
      ? (TRACK_HEADER + el.clientWidth) / 2
      : Math.max(TRACK_HEADER, clientX - el.getBoundingClientRect().left);
    const time = (el.scrollLeft + localX - TRACK_HEADER) / old;
    zoomRef.current = next;
    setZoom(next);
    cancelAnimationFrame(zoomFrame.current);
    zoomFrame.current = requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, TRACK_HEADER + time * next - localX);
    });
  }, [minZoom]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    let gestureScale = 1;
    let nativeGesture = false;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (!nativeGesture)
        zoomAt(zoomRef.current * Math.exp(-event.deltaY * 0.008), event.clientX);
    };
    const startGesture = (event: Event) => {
      event.preventDefault();
      gestureScale = 1;
      nativeGesture = true;
    };
    const changeGesture = (event: Event) => {
      event.preventDefault();
      const gesture = event as Event & { scale: number; clientX: number };
      if (gesture.scale > 0) {
        zoomAt(zoomRef.current * gesture.scale / gestureScale, gesture.clientX);
        gestureScale = gesture.scale;
      }
    };
    const endGesture = () => {
      nativeGesture = false;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", startGesture, { passive: false });
    el.addEventListener("gesturechange", changeGesture, { passive: false });
    el.addEventListener("gestureend", endGesture);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", startGesture);
      el.removeEventListener("gesturechange", changeGesture);
      el.removeEventListener("gestureend", endGesture);
    };
  }, [zoomAt]);
  const pixels = zoom,
    width = Math.max(Math.min(300, availableWidth), total * pixels);
  const stationaryTime = playing ? 0 : playhead;
  useEffect(() => {
    let frame = 0;
    function paint(time: number) {
      const el = viewport.current;
      const x = TRACK_HEADER + Math.min(time, total) * pixels;
      if (cursor.current)
        cursor.current.style.transform = `translate3d(${x}px,0,0)`;
      if (
        el &&
        !gesture.current &&
        playing &&
        x > el.scrollLeft + el.clientWidth - 24
      )
        el.scrollLeft = Math.max(0, x - el.clientWidth + 24);
    }
    paint(playing ? getPlaybackTime() : stationaryTime);
    if (playing) {
      const tick = () => {
        paint(getPlaybackTime());
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [stationaryTime, pixels, playing, getPlaybackTime, total]);
  useEffect(() => {
    const el = viewport.current;
    const item = revealItemId && content.current?.querySelector<HTMLElement>(
      `[data-timeline-item="${CSS.escape(revealItemId)}"]`,
    );
    if (!el || !item) return;
    const bounds = el.getBoundingClientRect();
    const clip = item.getBoundingClientRect();
    const left = clip.left - bounds.left;
    if (left < TRACK_HEADER || left > el.clientWidth - 40)
      el.scrollLeft += left - TRACK_HEADER - 16;
    if (clip.bottom > bounds.top + el.clientHeight)
      el.scrollTop += clip.bottom - bounds.top - el.clientHeight + 4;
    else if (clip.top < bounds.top + 28)
      el.scrollTop += clip.top - bounds.top - 28;
  }, [revealItemId]);
  function mediaRow(track: string | undefined, y: number) {
    const rows = [
      ...content.current!.querySelectorAll<HTMLElement>(
        ".sequence-row[data-track]",
      ),
    ].filter(
      (row) =>
        (["segments", "audio", "overlays"].includes(row.dataset.track!) ||
          row.dataset.track === track) &&
        (!track || row.dataset.track === track),
    );
    return rows.reduce<HTMLElement | undefined>((nearest, row) => {
      const box = row.getBoundingClientRect();
      const distance = Math.max(box.top - y, y - box.bottom, 0);
      if (!nearest) return row;
      const previous = nearest.getBoundingClientRect();
      return distance < Math.max(previous.top - y, y - previous.bottom, 0)
        ? row
        : nearest;
    }, undefined);
  }
  function rowGeometry(row?: HTMLElement) {
    return {
      rowTop: row
        ? row.getBoundingClientRect().top -
          content.current!.getBoundingClientRect().top
        : 26,
      rowHeight: row?.getBoundingClientRect().height || 42,
    };
  }
  function dropAt(e: {
    clientX: number;
    clientY: number;
    target: EventTarget | null;
    dataTransfer: DataTransfer;
  }): MediaDrop & { rowTop: number; rowHeight: number; valid: boolean } {
    const types = e.dataTransfer.types;
    const audio =
      types.includes("application/x-editai-track-audio") ||
      types.includes("application/x-editai-kind-audio") ||
      (e.dataTransfer.items.length > 0 &&
        [...e.dataTransfer.items].every((item) =>
          item.type.startsWith("audio/"),
        ));
    const image =
      types.includes("application/x-editai-kind-image") ||
      (e.dataTransfer.items.length > 0 &&
        [...e.dataTransfer.items].every((item) =>
          item.type.startsWith("image/"),
        ));
    const hit = (e.target as HTMLElement | null)?.closest<HTMLElement>(".sequence-row[data-track]") ?? undefined;
    const overlay = types.includes("application/x-editai-track-overlays") ||
      (image && (hit?.dataset.track === "texts" || hit?.dataset.track === "audio"));
    const intended = audio ? "audio" : overlay ? "overlays" : undefined;
    const redirected = !!intended && hit?.dataset.track !== intended;
    const row = intended
      ? redirected ? mediaRow(intended, e.clientY) : hit
      : mediaRow(undefined, e.clientY);
    const track = intended || row?.dataset.track;
    return {
      track:
        track === "audio" || track === "overlays"
          ? track
          : ("segments" as const),
      time: redirected ? getPlaybackTime() : Math.max(
        0,
        Math.min(
          total,
          (e.clientX -
            content.current!.getBoundingClientRect().left -
            TRACK_HEADER) /
            pixels,
        ),
      ),
      ...(redirected || row?.dataset.lane === undefined
        ? {}
        : { lane: Number(row.dataset.lane) }),
      ...rowGeometry(row),
      ...(redirected && { redirected }),
      valid: !(image && track === "audio"),
    };
  }

  function markerTime(drop: MediaDrop) {
    return drop.track === "segments"
      ? doc.segments
          .slice(0, insertionIndex(doc, drop.time))
          .reduce((n, s) => n + segmentDuration(s), 0)
      : drop.time;
  }

  function seek(e: PointerEvent<HTMLElement>) {
    const rect = content.current!.getBoundingClientRect();
    const time = Math.max(
      0,
      Math.min(total, (e.clientX - rect.left - TRACK_HEADER) / pixels),
    );
    if (cursor.current)
      cursor.current.style.transform = `translate3d(${TRACK_HEADER + time * pixels}px,0,0)`;
    onSeek(time);
  }

  function timelinePoint(e: PointerEvent<HTMLElement>) {
    const bounds = viewport.current!.getBoundingClientRect();
    const board = content.current!.getBoundingClientRect();
    return {
      x: Math.max(bounds.left + TRACK_HEADER, Math.min(bounds.right, e.clientX)) - board.left,
      y: Math.max(bounds.top + 28, Math.min(bounds.bottom, e.clientY)) - board.top,
    };
  }

  function beginMarquee(e: PointerEvent<HTMLElement>, item?: Marquee["item"]) {
    e.preventDefault();
    viewport.current!.setPointerCapture(e.pointerId);
    marquee.current = {
      origin: timelinePoint(e),
      started: false,
      additive: e.shiftKey || e.metaKey || e.ctrlKey,
      item,
    };
  }

  function selectionAt(e: PointerEvent<HTMLElement>) {
    const current = marquee.current;
    if (!current) return null;
    const point = timelinePoint(e);
    const { origin } = current;
    if (!current.started && Math.hypot(point.x - origin.x, point.y - origin.y) < 4) return null;
    current.started = true;
    const left = Math.min(point.x, origin.x);
    const top = Math.min(point.y, origin.y);
    const right = Math.max(point.x, origin.x);
    const bottom = Math.max(point.y, origin.y);
    const previous = highlighted.size ? highlighted : selected ? [selected] : [];
    const ids = new Set(current.additive ? previous : []);
    if (!current.items) {
      const board = content.current!.getBoundingClientRect();
      current.items = Array.from(
        content.current!.querySelectorAll<HTMLElement>("[data-timeline-item]"),
        (item) => {
          const rect = item.getBoundingClientRect();
          return {
            id: item.dataset.timelineItem!,
            left: rect.left - board.left,
            right: rect.right - board.left,
            top: rect.top - board.top,
            bottom: rect.bottom - board.top,
          };
        },
      );
    }
    for (const item of current.items) {
      if (item.left <= right && item.right >= left && item.top <= bottom && item.bottom >= top)
        ids.add(item.id);
    }
    return { box: { left, top, width: right - left, height: bottom - top }, ids };
  }

  function finishMarquee(e: PointerEvent<HTMLElement>) {
    const current = marquee.current;
    if (!current) return;
    const preview = selectionAt(e);
    marquee.current = null;
    setMarqueePreview(null);
    if (preview) onSelectItems(preview.ids);
    else if (current.item) onSelect(current.item.track, current.item.id, "range");
    else {
      onDeselect();
      seek(e);
    }
  }

  function begin(
    e: PointerEvent<HTMLElement>,
    track: Track,
    id: string,
    mode: "start" | "end" | "move",
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (mode === "move" && e.shiftKey) {
      beginMarquee(e, { track, id });
      return;
    }
    if (mode === "move" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSelect(track, id, "toggle");
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const group = highlighted.size > 1 && highlighted.has(id) ? timelineSelection(doc, highlighted) : undefined;
    if (!group) onSelect(track, id);
    if (mode === "move") seek(e);
    setTrimPreview(
      track === "segments" && mode !== "move" ? { base: doc, id } : null,
    );
    gesture.current = {
      base: doc,
      track,
      id,
      mode,
      group,
      x: e.clientX,
      y: e.clientY,
      width: Math.min(400, e.currentTarget.getBoundingClientRect().width),
      height: e.currentTarget.getBoundingClientRect().height,
      offset: Math.min(
        200,
        e.clientX - e.currentTarget.getBoundingClientRect().left,
      ),
      scroll: viewport.current?.scrollLeft || 0,
      latest: null,
    };
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g) return;
    const el = viewport.current!;
    const rect = el.getBoundingClientRect();
    if (e.clientX > rect.right - 32) el.scrollLeft += 12;
    if (e.clientX < rect.left + TRACK_HEADER + 24) el.scrollLeft -= 12;
    const dx = e.clientX - g.x + el.scrollLeft - g.scroll;
    if (Math.hypot(dx, e.clientY - g.y) < 3) return;
    try {
      const delta = e.altKey
        ? dx / pixels
        : snapTimelineDelta(
            g.base,
            g.track,
            g.id,
            g.mode,
            dx / pixels,
            8 / pixels,
          );
      if (g.group) {
        g.latest = null;
        g.latest = gestureTimelineSelection(g.base, g.group, g.mode, delta);
        setDraft(g.latest);
        return;
      }
      g.latest = gestureEdit(g.base, g.track, g.id, g.mode, delta);
      if (g.track !== "segments") {
        const baseLayer = g.base[g.track].find((x) => x.id === g.id)!;
        const timing =
          g.track === "texts"
            ? textTiming(g.base, baseLayer as Document["texts"][number])
            : baseLayer;
        const moved = g.latest[g.track].find((x) => x.id === g.id)!;
        const applied =
          g.mode === "end"
            ? moved.end - timing.end
            : moved.start - timing.start;
        if (
          Math.abs(dx / pixels - applied) * pixels > 24 ||
          Math.abs(e.clientY - g.y) > 28
        )
          g.latest = gestureEdit(g.base, g.track, g.id, g.mode, delta, true);
      }
      if (g.mode === "move") {
        let marker = 0;
        if (g.track === "segments") {
          const index = g.latest.segments.findIndex((s) => s.id === g.id);
          const next = g.latest.segments[index + 1];
          marker = next
            ? g.base.segments
                .slice(
                  0,
                  g.base.segments.findIndex((s) => s.id === next.id),
                )
                .reduce((n, s) => n + segmentDuration(s), 0)
            : duration(g.base);
        } else marker = g.latest[g.track].find((x) => x.id === g.id)!.start;
        setDragView({
          id: g.id,
          track: g.track,
          x: Math.max(
            8,
            Math.min(
              innerWidth - g.width - 8,
              e.clientX - Math.min(g.offset, g.width / 2),
            ),
          ),
          y: Math.max(
            8,
            Math.min(innerHeight - g.height - 8, e.clientY - g.height / 2),
          ),
          width: g.width,
          height: g.height,
          marker,
          ...rowGeometry(mediaRow(g.track, e.clientY)),
          valid:
            e.clientX >= rect.left + TRACK_HEADER &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom,
        });
      } else setDraft(g.latest);
    } catch {
      if (g.group && !g.latest) setDraft(null);
      /* Keep the last valid document during constrained single-item drags. */
    }
  }
  function finish(e: PointerEvent<HTMLElement>) {
    const g = gesture.current;
    gesture.current = null;
    setDraft(null);
    setDragView(null);
    setTrimPreview(null);
    const rect = viewport.current!.getBoundingClientRect();
    const inside =
      e.clientX >= rect.left + (g?.mode === "move" ? TRACK_HEADER : 0) &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (
      g?.track === "texts" && !g.group &&
      g.mode === "move" &&
      inside &&
      e.type !== "pointercancel" &&
      g.base === doc
    ) {
      const text = g.base.texts.find((t) => t.id === g.id)!;
      const rawStart =
        textTiming(g.base, text).start +
        (e.clientX - g.x + viewport.current!.scrollLeft - g.scroll) / pixels;
      if (rawStart >= duration(g.base)) {
        const next = structuredClone(g.base);
        next.texts = next.texts.filter((t) => t.id !== g.id);
        onChange(next);
        return;
      }
    }
    if (g?.group && !g.latest && e.type !== "pointercancel" &&
        Math.hypot(e.clientX - g.x, e.clientY - g.y) < 3) onSelect(g.track, g.id);
    if (
      g?.latest &&
      g.base === doc &&
      e.type !== "pointercancel" &&
      (g.mode !== "move" || inside)
    )
      onChange(g.latest);
  }
  function cancelGesture() {
    gesture.current = null;
    setDraft(null);
    setTrimPreview(null);
    setDragView(null);
  }
  function clip(
    track: Track,
    id: string,
    name: string,
    start: number,
    end: number,
  ) {
    return (
      <TimelineItem
        key={id}
        track={track}
        id={id}
        name={name}
        start={start}
        end={end}
        doc={shown}
        urls={urls}
        pixels={pixels}
        selected={marqueePreview ? "" : selected}
        highlighted={(marqueePreview?.ids ?? highlighted).has(id)}
        dragged={dragView?.id === id}
        nudge={(delta, mode = "move") => highlighted.size > 1 && highlighted.has(id)
          ? gestureTimelineSelection(doc, timelineSelection(doc, highlighted), mode, delta)
          : gestureEdit(doc, track, id, mode, delta)}
        onBegin={begin}
        onMove={move}
        onFinish={finish}
        onCancel={cancelGesture}
        onSelect={onSelect}
        onChange={onChange}
        onError={onError}
      />
    );
  }
  const leftTrim = draft ? trimPreview : null;
  const offsets = (leftTrim?.base || shown).segments.reduce<number[]>(
    (a, s) => [...a, (a.at(-1) ?? 0) + segmentDuration(s)],
    [0],
  );
  const roughStep = 56 / pixels;
  const scale = 10 ** Math.floor(Math.log10(roughStep));
  const step = Math.max(1, scale * ([1, 2, 5, 10].find((n) => n * scale >= roughStep) ?? 10));
  return (
    <div className="sequence-editor">
      <div
        className="sequence-viewport"
        ref={viewport}
        onPointerDown={(e) => {
          if (
            (e.target as HTMLElement).closest(
              "button,.sequence-item,.track-label,.sequence-ruler,.sequence-playhead,input",
            )
          )
            return;
          if (e.button !== 0) return;
          if (e.pointerType === "touch") {
            onDeselect();
            seek(e);
          } else beginMarquee(e);
        }}
        onPointerMove={(e) => {
          if (marquee.current) setMarqueePreview(selectionAt(e));
        }}
        onPointerUp={finishMarquee}
        onPointerCancel={() => {
          marquee.current = null;
          setMarqueePreview(null);
        }}
        onLostPointerCapture={() => {
          marquee.current = null;
          setMarqueePreview(null);
        }}
        onDragOver={(e) => {
          if (
            !e.dataTransfer.types.includes("Files") &&
            !e.dataTransfer.types.includes("application/x-editai-source")
          )
            return;
          e.preventDefault();
          const drop = dropAt(e);
          e.dataTransfer.dropEffect = drop.valid ? "copy" : "none";
          setDropView(drop);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setDropView(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const drop = dropAt(e);
          setDropView(null);
          if (!drop.valid) return;
          const id = e.dataTransfer.getData("application/x-editai-source");
          if (id) onSourceDrop(id, drop);
          else if (e.dataTransfer.files.length)
            onFilesDrop([...e.dataTransfer.files], drop);
        }}
      >
        <div
          className="sequence-content"
          ref={content}
          style={
            {
              width: width + TRACK_HEADER + END_SPACE,
              "--track-width": `${total * pixels}px`,
            } as React.CSSProperties
          }
        >
          <div
            className="sequence-ruler"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              onDeselect();
              seek(e);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId) && e.buttons === 1) seek(e);
            }}
          >
            <div className="timeline-zoom">
              <IconButton label={uiText("Zoom out timeline")} disabled={zoom <= minZoom} onClick={() => zoomAt(zoom / 1.5)}>
                <Minus size={15} />
              </IconButton>
              <IconButton label={uiText("Fit timeline to view")} onClick={() => zoomAt(fitZoom)}>
                <Maximize2 size={14} />
              </IconButton>
              <IconButton label={uiText("Zoom in timeline")} disabled={zoom >= MAX_ZOOM} onClick={() => zoomAt(zoom * 1.5)}>
                <Plus size={15} />
              </IconButton>
            </div>
            {Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => (
              <span key={i} style={{ left: TRACK_HEADER + i * step * pixels }}>
                {stamp(i * step)}
              </span>
            ))}
          </div>
          {Array.from({ length: 7 }, (_, lane) => ({
            lane,
            items: shown.overlays.filter(
              (o) => overlayLanes.get(o.id) === lane,
            ),
          }))
            .filter((row) => row.items.length || row.lane === 0)
            .map((row) => (
              <div
                key={row.lane}
                data-track="overlays"
                data-lane={row.lane}
                className="sequence-row overlay-row"
              >
                <div className="track-label">
                  <Layers size={16} />
                  <span>
                    {uiText("Overlay ")}
                    {row.lane + 1}
                  </span>
                </div>
                {row.items.map((o) =>
                  clip(
                    "overlays",
                    o.id,
                    shown.sources[o.sourceIndex].name,
                    o.start,
                    o.end,
                  ),
                )}
              </div>
            ))}
          <div
            data-track="segments"
            className="sequence-row main-row"
            aria-label={uiText("Video track")}
          >
            <div className="track-label">
              <Film size={16} />
              <span>
                {uiText("Video")}
                <small>
                  {shown.segments.length} {uiText(" clips")}
                </small>
              </span>
            </div>
            {shown.segments.map((s, i) => {
              const original = leftTrim?.base.segments.find(
                (x) => x.id === s.id,
              );
              const start =
                  offsets[i] +
                  (leftTrim?.id === s.id && original
                    ? (s.start - original.start) / s.speed
                    : 0),
                offset = start + segmentDuration(s);
              return clip(
                "segments",
                s.id,
                shown.sources[s.sourceIndex].name,
                start,
                offset,
              );
            })}
            <button
              className="sequence-add"
              aria-label={uiText("Add footage")}
              title={uiText("Add footage")}
              style={{ left: TRACK_HEADER + total * pixels + 6 }}
              onClick={onAdd}
            >
              <Plus size={18} />
            </button>
          </div>
          {textTracks.length ? (
            textTracks.map((row, i) => (
              <div
                data-track="texts"
                className={`sequence-row text-row ${row.name === "Auto captions" ? "auto-caption-row" : "manual-text-row"}`}
                data-text-kind={
                  row.name === "Auto captions" ? "caption" : "text"
                }
                key={"text" + i}
              >
                <div className="track-label">
                  <Subtitles size={16} />
                  <span>{row.name}</span>
                </div>
                {row.items.map((t) =>
                  clip(
                    "texts",
                    t.id,
                    t.text || "Text",
                    t.start,
                    Math.min(t.end, total),
                  ),
                )}
              </div>
            ))
          ) : (
            <div data-track="texts" className="sequence-row text-row">
              <div className="track-label">
                <Subtitles size={16} />
                <span>{uiText("Text")}</span>
              </div>
              <button
                className="empty-track-action"
                style={{ left: TRACK_HEADER + 12 }}
                onClick={onAddText}
              >
                <Plus size={13} />
                {uiText("Add text or captions")}
              </button>
            </div>
          )}
          {Array.from({ length: LANE_LIMITS.audio }, (_, i) => i)
            .filter(
              (lane) => lane === 0 || shown.audio.some((a) => a.lane === lane),
            )
            .map((lane) => (
              <div
                key={lane}
                data-track="audio"
                data-lane={lane}
                className="sequence-row audio-row"
                aria-label={uiText("Audio lane {0}", { 0: lane + 1 })}
              >
                <div className="track-label">
                  <Music size={16} />
                  <span>
                    {uiText("Audio ")}
                    {lane + 1}
                  </span>
                </div>
                {!shown.audio.some((a) => a.lane === lane) && (
                  <button
                    className="empty-track-action"
                    aria-label={uiText("Add audio to timeline")}
                    style={{ left: TRACK_HEADER + 12 }}
                    onClick={onAddAudio}
                  >
                    <Plus size={13} />
                    {uiText("Add audio")}
                  </button>
                )}
                {shown.audio
                  .filter((a) => a.lane === lane)
                  .map((a) =>
                    clip(
                      "audio",
                      a.id,
                      shown.sources[a.sourceIndex].name,
                      a.start,
                      a.end,
                    ),
                  )}
              </div>
            ))}
          {marqueePreview && <div className="timeline-marquee" aria-hidden="true" style={marqueePreview.box} />}
          <div
            ref={cursor}
            className="sequence-playhead"
            data-testid="timeline-cursor"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              onDeselect();
              seek(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) seek(e);
            }}
            style={{ left: 0 }}
          >
            <span />
          </div>
          {(dropView || dragView?.valid) && (
            <div
              className={`timeline-drop-marker ${dropView && !dropView.valid ? "invalid" : ""}`}
              data-drop-track={dropView?.track || dragView!.track}
              style={{
                top: (dropView || dragView)!.rowTop + 3,
                height: Math.max(12, (dropView || dragView)!.rowHeight - 6),
                left:
                  TRACK_HEADER +
                  (dropView ? markerTime(dropView) : dragView!.marker) * pixels,
              }}
            >
              <span>
                {dropView
                  ? dropView.valid
                    ? `${dropView.track === "segments" ? "Insert video" : dropView.track === "audio" ? "Drop audio" : "Drop overlay"} · ${stamp(markerTime(dropView))}`
                    : uiText("Use video or overlays")
                  : uiText("Drop here")}
              </span>
            </div>
          )}
          <input
            className="sequence-seek"
            style={{ left: TRACK_HEADER, width: total * pixels }}
            aria-label={uiText("Timeline playhead")}
            type="range"
            min={0}
            max={total}
            step={0.01}
            value={Math.min(playhead, total)}
            onChange={(e) => onSeek(+e.target.value)}
          />
        </div>
      </div>{" "}
      {dragView &&
        createPortal(
          <div
            className={`clip-drag-ghost ${dragView.valid ? "" : "invalid"}`}
            style={{
              left: dragView.x,
              top: dragView.y,
              width: dragView.width,
              height: dragView.height,
            }}
          >
            {(() => {
              const item = doc[dragView.track].find(
                (x) => x.id === dragView.id,
              )!;
              if (!item) return null;
              if ("sourceIndex" in item) {
                const source = doc.sources[item.sourceIndex];
                return (
                  source.kind === "audio" ? <Music size={16} /> : (
                    <ClipFrames
                      library
                      url={urls[source.id]}
                      start={0}
                      end={source.duration}
                      image={source.kind === "image"}
                    />
                  )
                );
              }
              return (
                <strong>{"text" in item ? item.text : uiText("Layer")}</strong>
              );
            })()}
          </div>,
          document.body,
        )}
    </div>
  );
}
