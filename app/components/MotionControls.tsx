"use client";
import { t as uiText } from "@/lib/editor/i18n";

import { useState, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import type { MotionSettings } from "@/lib/editor/motion";
import type { TextLayer } from "@/lib/editor/model";
import { DEFAULT_WORD_HIGHLIGHT } from "@/lib/editor/text-motion";
import { ColorPicker } from "./ColorPicker";
import { AnimationPicker } from "./AnimationPicker";
import { IconButton, Range } from "./ui";

export function MotionControls({
  value,
  onChange,
  media = false,
  preview,
  wordStyle,
  onWordStyleChange,
}: {
  value: MotionSettings;
  onChange: (patch: MotionSettings) => void;
  media?: boolean;
  preview?: ReactNode;
  wordStyle?: Pick<TextLayer, "wordHighlightColor" | "wordHighlightBackground" | "wordHighlightScale">;
  onWordStyleChange?: (patch: NonNullable<typeof wordStyle>) => void;
}) {
  const [outgoing, setOutgoing] = useState(false);
  const incoming = value.animationIn || "none";
  const exiting = value.animationOut || "none";
  return (
    <details
      className="motion-controls appearance-section"
      data-section="animation"
    >
      <summary>
        {media ? uiText("Clip animation") : uiText("Text animation")}
        <span className="motion-reset">
          <IconButton
            label={
              media
                ? uiText("Reset clip animation")
                : uiText("Reset text animation")
            }
            onClick={() =>
              onChange({
                animationIn: "none",
                animationOut: "none",
                animationDuration: 0.35,
              })
            }
          >
            <RotateCcw size={15} />
          </IconButton>
        </span>
      </summary>
      <div
        className="motion-directions"
        aria-label={
          media
            ? uiText("Clip animation direction")
            : uiText("Text animation direction")
        }
      >
        <button
          type="button"
          aria-pressed={!outgoing}
          onClick={() => setOutgoing(false)}
        >
          <small>{uiText("IN")}</small>
          {uiText("Entrance ")}
          <span>{incoming}</span>
        </button>
        <button
          type="button"
          aria-pressed={outgoing}
          onClick={() => setOutgoing(true)}
        >
          <small>{uiText("OUT")}</small>
          {uiText("Exit ")}
          <span>{exiting}</span>
        </button>
      </div>
      <AnimationPicker
        key={String(outgoing)}
        label={
          media
            ? outgoing
              ? uiText("Clip exit animation")
              : uiText("Clip entrance animation")
            : outgoing
              ? uiText("Exit animation")
              : uiText("Animation")
        }
        value={outgoing ? exiting : incoming}
        outgoing={outgoing}
        duration={value.animationDuration ?? 0.35}
        media={media}
        preview={preview}
        onChange={(name) =>
          onChange(outgoing ? { animationOut: name } : { animationIn: name })
        }
      />
      {!outgoing && incoming === "wordHighlight" && wordStyle && onWordStyleChange && (
        <fieldset className="text-appearance-group word-highlight-controls">
          <legend>{uiText("Active word")}</legend>
          {([
            ["wordHighlightColor", "Word color", DEFAULT_WORD_HIGHLIGHT, DEFAULT_WORD_HIGHLIGHT],
            ["wordHighlightBackground", "Word background", "#245cb2", "transparent"],
          ] as const).map(([field, label, enabledColor, defaultColor]) => {
            const color = wordStyle[field] ?? defaultColor;
            return (
              <div key={field}>
                <label>
                  <input type="checkbox" checked={color !== "transparent"}
                    onChange={(event) => onWordStyleChange({ [field]: event.target.checked ? enabledColor : "transparent" })} />
                  {uiText(label)}
                </label>
                {color !== "transparent" && (
                  <ColorPicker label={uiText(label)} value={color}
                    onChange={(color) => onWordStyleChange({ [field]: color })} />
                )}
              </div>
            );
          })}
          <label>
            <input type="checkbox" checked={(wordStyle.wordHighlightScale ?? 1) > 1}
              onChange={(event) => onWordStyleChange({ wordHighlightScale: event.target.checked ? 1.12 : 1 })} />
            {uiText("Enlarge the active word")}
          </label>
          {(wordStyle.wordHighlightScale ?? 1) > 1 && (
            <Range label="Active word size" displayScale={100} unit="%" min={1.02} max={1.24}
              step={0.01} value={wordStyle.wordHighlightScale!}
              onChange={(wordHighlightScale) => onWordStyleChange({ wordHighlightScale })} />
          )}
        </fieldset>
      )}
      <Range
        label={
          media
            ? uiText("Clip animation duration")
            : uiText("Animation duration")
        }
        value={value.animationDuration ?? 0.35}
        min={0.1}
        max={2}
        step={0.05}
        resetValue={0.35}
        onChange={(animationDuration) => onChange({ animationDuration })}
      />
    </details>
  );
}
