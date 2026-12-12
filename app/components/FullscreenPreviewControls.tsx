"use client";
import { useEffect, useRef, type RefObject } from "react";
import { Minimize, Pause, Play } from "lucide-react";
import { t as uiText } from "@/lib/editor/i18n";
import { formatTime } from "@/lib/editor/time";

export function FullscreenPreviewControls({
  stage, playing, playhead, duration, onTogglePlay, onSeek, onExit,
}: {
  stage: RefObject<HTMLDivElement | null>;
  playing: boolean;
  playhead: number;
  duration: number;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onExit: () => void;
}) {
  const controls = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const surface = stage.current;
    const bar = controls.current;
    if (!surface || !bar) return;
    let timeout: number | undefined;
    let keyboard = false;
    const isFullscreen = () => document.fullscreenElement === surface;
    const hide = () => {
      surface.removeAttribute("data-fullscreen-cursor");
      bar.removeAttribute("data-visible");
    };
    const clear = () => {
      window.clearTimeout(timeout);
      keyboard = false;
      bar.removeAttribute("data-keyboard");
      hide();
    };
    const pointerMoved = (event: PointerEvent) => {
      if (!isFullscreen()) return;
      keyboard = false;
      bar.removeAttribute("data-keyboard");
      const overBar = bar.contains(event.target as Node);
      const bounds = surface.getBoundingClientRect();
      surface.setAttribute("data-fullscreen-cursor", "");
      bar.toggleAttribute("data-visible", overBar || event.clientY >= bounds.top + bounds.height / 2);
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        if (!bar.matches(":hover") && !keyboard) hide();
      }, 1500);
    };
    const pointerLeft = () => {
      if (!keyboard) hide();
    };
    const keyPressed = (event: KeyboardEvent) => {
      if (isFullscreen() && event.key === "Tab") {
        keyboard = true;
        bar.setAttribute("data-keyboard", "");
      }
    };
    surface.addEventListener("pointermove", pointerMoved);
    surface.addEventListener("pointerdown", pointerMoved);
    surface.addEventListener("pointerleave", pointerLeft);
    document.addEventListener("fullscreenchange", clear);
    document.addEventListener("keydown", keyPressed, true);
    return () => {
      clear();
      surface.removeEventListener("pointermove", pointerMoved);
      surface.removeEventListener("pointerdown", pointerMoved);
      surface.removeEventListener("pointerleave", pointerLeft);
      document.removeEventListener("fullscreenchange", clear);
      document.removeEventListener("keydown", keyPressed, true);
    };
  }, [stage]);

  return (
    <div ref={controls} className="fullscreen-preview-controls" role="group" aria-label={uiText("Fullscreen playback")}>
      <button type="button" onClick={onTogglePlay} aria-label={playing ? uiText("Pause") : uiText("Play")}>
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
      </button>
      <input
        type="range"
        aria-label={uiText("Fullscreen playhead")}
        aria-valuetext={`${formatTime(playhead)} / ${formatTime(duration)}`}
        min={0}
        max={duration}
        step="any"
        value={Math.min(playhead, duration)}
        onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
        onKeyDown={(event) => {
          if (event.code !== "Space") return;
          event.preventDefault();
          onTogglePlay();
        }}
      />
      <span aria-hidden="true">{formatTime(playhead)} / {formatTime(duration)}</span>
      <button type="button" onClick={onExit} aria-label={uiText("Exit fullscreen")}>
        <Minimize size={16} />
      </button>
    </div>
  );
}
