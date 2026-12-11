"use client";
import { t as uiText } from "@/lib/editor/i18n";

import { RotateCcw, AudioLines } from "lucide-react";
import {
  appearance,
  duration,
  type Appearance,
  type Document,
  type Segment,
  type Overlay,
  type AudioLayer,
} from "@/lib/editor/model";
import type { TimelineSelection, Track } from "@/lib/editor/timeline";
import { AppearanceEditor } from "./AppearanceEditor";
import { MotionControls } from "./MotionControls";
import { ClipFrames } from "./ClipFrames";
import { AudioFadeControls } from "./AudioFadeControls";
import { Button, IconButton, Range } from "./ui";
export function SelectedMediaInspector({
  doc,
  selection,
  group,
  urls,
  filter,
  onChange,
  onCrop,
  onExtract,
  onReplace,
}: {
  doc: Document;
  selection: { track: Track; id: string };
  group?: TimelineSelection[];
  urls: Record<string, string>;
  filter: boolean;
  onChange: (d: Document) => void;
  onCrop: () => void;
  onExtract: () => void;
  onReplace: (ids: string[]) => void;
}) {
  const item =
    selection.track === "audio"
      ? doc.audio.find((x) => x.id === selection.id)
      : selection.track === "overlays"
        ? doc.overlays.find((x) => x.id === selection.id)
        : doc.segments.find((x) => x.id === selection.id);
  if (!item)
    return (
      <p className="panel-note">{uiText("Select an item on the timeline.")}</p>
    );
  const source = doc.sources[item.sourceIndex];
  const selected = group ?? [selection];
  const targets = selected.filter((entry) => entry.track !== "texts");
  const media = targets.map(({ track, id }) =>
    doc[track as "segments" | "overlays" | "audio"].find((clip) => clip.id === id)!);
  const allVisual = targets.every(({ track }) => track !== "audio");
  const allAudio = targets.every(({ track }) => track === "audio");
  const allPlayable = media.every((clip) => doc.sources[clip.sourceIndex].kind !== "image");
  const canExtract = targets.every(({ track }, index) => track === "segments" &&
    doc.sources[media[index].sourceIndex].kind === "video" &&
    doc.sources[media[index].sourceIndex].hasAudio !== false);
  type EditableMedia = Partial<Segment & Overlay & AudioLayer> & { start: number; end: number };
  const update = (fn: (clip: EditableMedia, track: Track) => void) => {
    const next = structuredClone(doc);
    for (const { track, id } of targets) {
      const clip = next[track as "segments" | "overlays" | "audio"].find((x) => x.id === id);
      if (clip) fn(clip, track);
    }
    onChange(next);
  };
  function editAppearance(edit: (value: Appearance) => void) {
    update((clip) => edit(clip.appearance ??= appearance()));
  }
  const audio = selection.track === "audio", overlay = selection.track === "overlays";
  const a =
    "appearance" in item ? item.appearance || appearance() : appearance();
  if (filter)
    return !allVisual ? (
      <p className="panel-note">
        {uiText("Select video or an image to apply a filter.")}
      </p>
    ) : (
      <>
        <MotionControls
          media
          value={a}
          preview={
            <ClipFrames
              library
              url={urls[source.id]}
              start={
                audio || overlay ? (item as Overlay).sourceStart : item.start
              }
              end={source.duration}
              image={source.kind === "image"}
            />
          }
          onChange={(patch) =>
            editAppearance((value) => Object.assign(value, patch))
          }
        />
        <AppearanceEditor
          mode="filters"
          onResetAdjustments={() =>
            update((x, track) => {
              x.appearance = {
                ...(x.appearance ?? appearance()),
                brightness: 0,
                contrast: 1,
                saturation: 1,
                warmth: 0,
                adjustments: {},
                opacity: 1,
              };
              if (track === "overlays") x.opacity = 1;
            })
          }
          opacityControl={
            <Range
              label="Opacity"
              min={0}
              max={1}
              resetValue={1}
              value={
                overlay
                  ? (item as Document["overlays"][number]).opacity
                  : a.opacity
              }
              onChange={(n) =>
                update((x, track) => {
                  if (track === "overlays") x.opacity = n;
                  else {
                    x.appearance ??= appearance();
                    x.appearance.opacity = n;
                  }
                })
              }
            />
          }
          value={a}
          onChange={(value) => update((x) => { x.appearance = value; })}
          onEdit={editAppearance}
          url={urls[source.id]}
          image={source.kind === "image"}
          sourceDuration={source.duration}
        />
      </>
    );
  return (
    <>
      <section
        data-section="playback"
        className="appearance-section selected-media-settings"
      >
        <div className="section-heading">
          <h3>
            {group ? uiText("Playback") : audio
              ? uiText("Audio")
              : overlay
                ? uiText("Overlay")
                : uiText("Clip")}
          </h3>
          {(!group || allPlayable) && (
            <IconButton
              label={uiText("Reset playback")}
              onClick={() =>
                update((x, track) => {
                  if (group && track !== "segments") {
                    x.end = Math.min(duration(doc), x.start + (x.end - x.start) * (x.speed ?? 1));
                  }
                  x.speed = 1;
                  x.volume = track === "overlays" ? 0 : 1;
                  x.fadeIn = 0;
                  x.fadeOut = 0;
                  if (track === "audio") x.muted = false;
                })
              }
            >
              <RotateCcw size={15} />
            </IconButton>
          )}
        </div>
        {!group && <p className="clip-name">{source.name}</p>}
        {allPlayable && (
          <>
            <Range
              label="Volume"
              min={0}
              max={1}
              resetValue={overlay ? 0 : 1}
              value={item.volume ?? (overlay ? 0 : 1)}
              onChange={(n) =>
                update((x) => {
                  x.volume = n;
                })
              }
            />
            {allAudio && (
              <AudioFadeControls
                value={item}
                onChange={(patch) => update((x) => Object.assign(x, patch))}
              />
            )}
            <Range
              label={audio ? uiText("Audio speed") : uiText("Speed")}
              min={0.25}
              max={4}
              step={0.05}
              resetValue={1}
              value={item.speed ?? 1}
              onChange={(n) =>
                update((x, track) => {
                  if (track !== "segments")
                    x.end = Math.min(
                      duration(doc),
                      x.start + ((x.end - x.start) * (x.speed ?? 1)) / n,
                    );
                  x.speed = n;
                })
              }
            />
          </>
        )}
        {canExtract && (
          <Button secondary onClick={onExtract}>
            <AudioLines size={15} />
            {uiText("Extract audio")}
          </Button>
        )}
        {allAudio && (
          <>
            <Button secondary onClick={() => onReplace(targets.map(({ id }) => id))}>
              {uiText("Replace audio")}
            </Button>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={(item as Document["audio"][number]).muted ?? false}
                onChange={(e) =>
                  update((x) => {
                    x.muted = e.target.checked;
                  })
                }
              />
              {uiText("Mute audio")}
            </label>
          </>
        )}
      </section>
      {allVisual && (
        <AppearanceEditor
          value={a}
          onResetCrop={() =>
            update((x, track) => {
              const defaults = appearance();
              x.appearance = {
                ...(x.appearance ?? appearance()),
                crop: defaults.crop,
                rotation: 0,
                flipX: false,
                flipY: false,
              };
              delete x.appearance.cameraZoom;
              if (track === "overlays") (x as Overlay).rotation = 0;
            })
          }
          onChange={(value) => update((x) => { x.appearance = value; })}
          onEdit={editAppearance}
          onCrop={onCrop}
        />
      )}
    </>
  );
}
