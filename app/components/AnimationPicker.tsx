"use client";
import { t as uiText } from "@/lib/editor/i18n";
import { useEffect, useRef, type ReactNode } from "react";
import {
  MEDIA_ANIMATIONS,
  TEXT_ANIMATIONS,
  motionAt,
} from "@/lib/editor/motion";

function MotionSample({
  animation,
  outgoing,
  duration,
  media,
  children,
}: {
  animation: string;
  outgoing: boolean;
  duration: number;
  media: boolean;
  children: ReactNode;
}) {
  const stage = useRef<HTMLSpanElement>(null);
  const sample = useRef<HTMLSpanElement>(null);
  const wordAnimation = animation === "wordByWord" || animation === "wordHighlight";
  useEffect(() => {
    const element = sample.current;
    if (!element || !stage.current || animation === "none") return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let playing: globalThis.Animation[] = [];
    const replay = () => {
      playing.forEach((item) => item.cancel());
      playing = [];
      if (!visible || preference.matches) return;
      if (wordAnimation) {
        const words = element.querySelectorAll<HTMLElement>("span");
        playing = [...words].map((word, index) => {
          const start = 0.08 + index * 0.23;
          if (animation === "wordByWord") return word.animate([
            { opacity: 0, transform: "scale(.85)", offset: 0 },
            { opacity: 0, transform: "scale(.85)", offset: start - 0.001 },
            { opacity: 1, transform: "scale(.85)", offset: start },
            { opacity: 1, transform: "scale(1.08)", offset: start + 0.04 },
            { opacity: 1, transform: "scale(1)", offset: start + 0.09 },
            { opacity: 1, transform: "scale(1)", offset: 1 },
          ], { duration: 1550, iterations: Infinity });
          return word.animate([
            { color: "inherit", offset: 0 },
            { color: "inherit", offset: start - 0.001 },
            { color: "#ffe066", offset: start },
            { color: "#ffe066", offset: index === words.length - 1 ? 1 : start + 0.229 },
            { color: index === words.length - 1 ? "#ffe066" : "inherit", offset: index === words.length - 1 ? 1 : start + 0.23 },
            { color: index === words.length - 1 ? "#ffe066" : "inherit", offset: 1 },
          ], { duration: 1550, iterations: Infinity });
        });
        return;
      }
      const length = Math.max(1, duration * 4);
      const frames = Array.from({ length: 25 }, (_, index) => {
        const t = (duration * index) / 24;
        const motion = motionAt(
          {
            animationIn: outgoing ? "none" : animation,
            animationOut: outgoing ? animation : "none",
            animationDuration: duration,
          },
          outgoing ? length - duration + t : t,
          length,
          4,
        );
        return {
          offset: t / (duration + 0.7),
          opacity: motion.opacity,
          transform: `translate(${motion.offsetX * 62}px, ${motion.offsetY * (media ? 46 : 300)}px) scale(${motion.scale})`,
          filter: `blur(${motion.blur * 0.12}px)`,
          clipPath: `inset(0 ${(1 - motion.visibleCharacters / 4) * 100}% 0 0)`,
        };
      });
      playing = [element.animate(
        [...frames, { ...frames[frames.length - 1], offset: 1 }],
        { duration: (duration + 0.7) * 1000, iterations: Infinity },
      )];
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      replay();
    });
    // Observe the stationary card. A sliding sample leaves the crop every loop.
    observer.observe(stage.current);
    preference.addEventListener("change", replay);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", replay);
      playing.forEach((item) => item.cancel());
    };
  }, [animation, outgoing, duration, media, wordAnimation]);
  return (
    <span className="animation-sample-stage" ref={stage} aria-hidden="true">
      <span ref={sample} className={`animation-sample animation-${animation}`} style={{ animation: "none" }}>
        {wordAnimation ? ["One", "two", "three"].map((word) => <span key={word}>{uiText(word)}</span>) : children}
      </span>
    </span>
  );
}
export function AnimationPicker({
  label,
  value,
  onChange,
  media = false,
  preview,
  outgoing = false,
  duration = 0.35,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  media?: boolean;
  preview?: ReactNode;
  outgoing?: boolean;
  duration?: number;
}) {
  return (
    <fieldset
      className={`animation-picker${media ? " media-animation-picker" : ""}${outgoing ? " animation-outgoing" : ""}`}
    >
      <legend>{uiText(label)}</legend>
      <div>
        {(media ? MEDIA_ANIMATIONS : TEXT_ANIMATIONS)
          .filter((animation) => !outgoing || (animation !== "wordByWord" && animation !== "wordHighlight"))
          .map((animation) => (
          <button
            key={animation}
            type="button"
            aria-label={`${label}: ${animation}`}
            aria-pressed={animation === value}
            title={!outgoing && animation === "slideLeft" ? uiText("Enters from the right")
              : !outgoing && animation === "slideRight" ? uiText("Enters from the left") : undefined}
            onClick={() => onChange(animation)}
          >
            <MotionSample
              animation={animation}
              outgoing={outgoing}
              duration={duration}
              media={media}
            >
              {preview || uiText("Text")}
            </MotionSample>
            <span>
              {uiText(
                animation[0].toUpperCase() +
                  animation.slice(1).replace(/([A-Z])/g, " $1").toLowerCase(),
              )}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
