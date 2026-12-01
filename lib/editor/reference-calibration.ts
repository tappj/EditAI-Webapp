import type { TextObservation } from "./reference-observations.ts";
import type { Document, TextLayer } from "./model.ts";
import { evaTextFont } from "./fonts.ts";
import { textFont, textLayout } from "./text-layout.ts";

export type ReferenceBox = {
  lines: string[];
  lineCenters?: number[] | null;
  left: number;
  top: number;
  right: number;
  bottom: number;
  strokeWidth: number;
};
export type ReferenceLayout = ReferenceBox & {
  scope: "text" | "captions";
};
const words = (s: string) =>
  s
    .toLocaleLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ");
export function referenceLineBreaks(text: string, lines: string[]) {
  if (text.includes("\n")) return text;
  const joined = lines.join("\n");
  const emoji =
    text.match(
      /[\p{Extended_Pictographic}\p{Regional_Indicator}](?:[\uFE0F\u200D\p{Emoji_Modifier}\p{Extended_Pictographic}])*/gu,
    ) || [];
  return joined + emoji.filter((e) => !joined.includes(e)).join("");
}

export async function prepareReferenceBoxes(
  operations: {
    referenceBox?: ReferenceBox | null;
    style?: {
      font?: string | null;
      fontWeight?: number | null;
      italic?: boolean | null;
    } | null;
  }[],
) {
  const fonts = new Set(
    operations
      .filter((op) => op.referenceBox)
      .map(({ style }) =>
        textFont(
          {
            font: (style?.font && evaTextFont(style.font)) || "TikTok Sans",
            fontWeight: style?.fontWeight ?? 600,
            italic: style?.italic ?? false,
          },
          48,
        ),
      ),
  );
  if (!fonts.size) return null;
  await Promise.all([...fonts].map((font) => document.fonts.load(font)));
  return document.createElement("canvas").getContext("2d")!;
}

/** Fit a single editable box by its visible ink, including the selected font's
 * baseline, while keeping a short placeholder at the reference font size. */
export function calibratedReferenceBox(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  box: ReferenceBox,
  width: number,
  height: number,
  observations: TextObservation[] = [],
): TextLayer {
  const clamp = (n: number, low: number, high: number) =>
    Math.min(high, Math.max(low, n));
  const distance = (o: TextObservation) =>
    Math.abs(o.left - box.left) +
    Math.abs(o.right - box.right) +
    Math.abs(o.top - box.top) +
    Math.abs(o.bottom - box.bottom);
  const sample = words(box.lines.join(" "));
  const observed = observations
    .filter(
      (o) =>
        sample &&
        words(o.lines.join(" ")) === sample &&
        o.lines.length === box.lines.length &&
        (distance(o) < 0.17 || (o.confidence >= 90 && distance(o) < 0.38)),
    )
    .sort(
      (a, b) => distance(a) - distance(b) || b.confidence - a.confidence,
    )[0];
  const stroke = (observed?.strokeWidth ?? box.strokeWidth) * width;
  const rim = stroke / 2;
  const left = observed
    ? Math.max(0, observed.left * width - rim)
    : box.left * width;
  const right = observed
    ? Math.min(width, observed.right * width + rim)
    : box.right * width;
  const top = observed
    ? Math.max(0, observed.top * height - rim)
    : box.top * height;
  const bottom = observed
    ? Math.min(height, observed.bottom * height + rim)
    : box.bottom * height;
  const roomWidth = Math.max(1, right - left - stroke);
  const roomHeight = Math.max(1, bottom - top - stroke);
  const measure = (lines: string[], size: number) => {
    ctx.font = textFont(layer, size);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if ("letterSpacing" in ctx)
      ctx.letterSpacing = (layer.letterSpacing ?? 0) * size + "px";
    return lines.map((line) => ctx.measureText(line));
  };
  const inkWidth = (metrics: TextMetrics[]) =>
    Math.max(
      1,
      ...metrics.map((m) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
    );
  const ink = (metrics: TextMetrics[], step: number) => {
    const top = Math.min(
      ...metrics.map((m, i) => i * step - m.actualBoundingBoxAscent),
    );
    const bottom = Math.max(
      ...metrics.map((m, i) => i * step + m.actualBoundingBoxDescent),
    );
    return bottom - top;
  };
  const reference = measure(box.lines, 100);
  const target = layer.text.split("\n");
  const targetMetrics = measure(target, 100);
  // Give each line enough room for descenders and the following ascenders.
  // If the visual box is short, reduce font size before tightening the lines.
  const clearStep = (metrics: TextMetrics[]) =>
    Math.max(
      100,
      ...metrics
        .slice(1)
        .map(
          (line, i) =>
            metrics[i].actualBoundingBoxDescent +
            line.actualBoundingBoxAscent +
            3,
        ),
    );
  const minStep = Math.max(clearStep(reference), clearStep(targetMetrics));
  const preferredStep = Math.max(
    minStep,
    100 * (1.2 + clamp(layer.lineSpacing ?? -0.14, -0.2, 1)),
  );
  const multiline = targetMetrics.length > 1;
  const centers = observed?.lineCenters ?? box.lineCenters;
  const referenceSize = Math.min(
    (roomWidth * 100) / inkWidth(reference),
    (roomHeight * 100) / Math.max(1, ink(reference, preferredStep)),
  );
  const size = clamp(
    Math.min(
      referenceSize,
      (100 * roomWidth) / inkWidth(targetMetrics),
      (100 * roomHeight) / Math.max(1, ink(targetMetrics, preferredStep)),
    ),
    0.01 * width,
    0.3 * width,
  );
  let spacing = 0;
  if (multiline) {
    const last = targetMetrics.at(-1)!;
    const allowedStep =
      ((roomHeight * 100) / size -
        targetMetrics[0].actualBoundingBoxAscent -
        last.actualBoundingBoxDescent) /
      (targetMetrics.length - 1);
    let step = preferredStep;
    if (centers?.length === reference.length && reference.length > 1) {
      const inkCenter = (m: TextMetrics) =>
        (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
      step =
        (((centers.at(-1)! - centers[0]) * height * 100) / size -
          inkCenter(reference.at(-1)!) +
          inkCenter(reference[0])) /
        (reference.length - 1);
    }
    spacing = clamp(
      Math.min(step, allowedStep) / 100 - 1.2,
      minStep / 100 - 1.2,
      1,
    );
  }
  const t: TextLayer = {
    ...layer,
    size: size / width,
    lineSpacing: spacing,
    outline: stroke > 0,
    outlineWidth: stroke > 0 ? stroke / width : layer.outlineWidth,
  };
  const metrics = measure(target, size);
  const advance = Math.max(
    ...metrics.map((m) =>
      Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
    ),
  );
  const padding = Math.max(
    size * 0.18,
    (t.backgroundPadding ?? 0.012) * width,
    stroke,
  );
  // Reserve the reference width so a short placeholder leaves room to type.
  t.boxWidth = clamp(
    (Math.max(advance, roomWidth) + 2 * padding + 1) / width,
    0.05,
    0.96,
  );
  const layout = textLayout(ctx, t, width, height);
  const placed = measure(layout.lines, size).map((m, i) => {
    const x =
      t.alignment === "left"
        ? -layout.contentWidth / 2
        : t.alignment === "right"
          ? layout.contentWidth / 2 - m.width
          : -m.width / 2;
    const y = (i - (layout.lines.length - 1) / 2) * layout.lineHeight;
    return {
      left: (x - m.actualBoundingBoxLeft) * layout.fit - rim,
      right: (x + m.actualBoundingBoxRight) * layout.fit + rim,
      top: (y - m.actualBoundingBoxAscent) * layout.fit - rim,
      bottom: (y + m.actualBoundingBoxDescent) * layout.fit + rim,
    };
  });
  const inkLeft = Math.min(...placed.map((m) => m.left));
  const inkRight = Math.max(...placed.map((m) => m.right));
  const inkTop = Math.min(...placed.map((m) => m.top));
  const inkBottom = Math.max(...placed.map((m) => m.bottom));
  const x =
    t.alignment === "left"
      ? left - inkLeft
      : t.alignment === "right"
        ? right - inkRight
        : (left + right - inkLeft - inkRight) / 2;
  t.x = clamp(clamp(x, -inkLeft, width - inkRight) / width, 0, 1);
  t.y = clamp(
    clamp(
      (top + bottom - inkTop - inkBottom) / 2,
      -inkTop,
      height - inkBottom,
    ) / height,
    0,
    1,
  );
  return t;
}
/** Calibrate against observed reference ink, not an estimated CSS font size.
 * Reference words are measurement samples only. Only whitespace may transfer
 * when a title already contains the exact same source-grounded words. */
export function calibratedText(
  ctx: CanvasRenderingContext2D,
  t: TextLayer,
  m: ReferenceLayout,
  width: number,
  height: number,
): TextLayer {
  if (
    !m.lines?.length ||
    m.lines.length > 5 ||
    ![m.left, m.top, m.right, m.bottom, m.strokeWidth].every(Number.isFinite) ||
    m.left < 0 ||
    m.right > 1 ||
    m.top < 0 ||
    m.bottom > 1 ||
    m.right <= m.left ||
    m.bottom <= m.top ||
    m.strokeWidth < 0 ||
    m.strokeWidth > 0.02
  )
    return t;
  const inkWidth = (m.right - m.left) * width,
    inkHeight = (m.bottom - m.top) * height;
  if (
    inkWidth < width * 0.08 ||
    inkHeight < height * 0.01 ||
    inkHeight > height * 0.4
  )
    return t;
  const stroke = m.strokeWidth * width;
  const measure = (size: number) => {
    ctx.font = textFont(t, size);
    ctx.textBaseline = "middle";
    if ("letterSpacing" in ctx)
      ctx.letterSpacing = (t.letterSpacing ?? 0) * size + "px";
    return m.lines.map((line) => ctx.measureText(line));
  };
  // Solve the font's actual advance width, including the reference's outline.
  let lo = width * 0.02,
    hi = width * 0.2;
  for (let i = 0; i < 20; i++) {
    const size = (lo + hi) / 2;
    if (Math.max(...measure(size).map((x) => x.width)) + stroke > inkWidth)
      hi = size;
    else lo = size;
  }
  const size = (lo + hi) / 2,
    metrics = measure(size);
  const ascent = Math.max(...metrics.map((x) => x.actualBoundingBoxAscent)),
    descent = Math.max(...metrics.map((x) => x.actualBoundingBoxDescent));
  const spacing =
    m.lines.length > 1
      ? Math.max(
          0,
          Math.min(
            1,
            (inkHeight - stroke - ascent - descent) /
              (m.lines.length - 1) /
              size -
              1.2,
          ),
        )
      : Math.min(0.2, t.lineSpacing ?? 0);
  const title = t.kind === "text" && !t.anchor;
  const text =
    title && words(t.text) === words(m.lines.join(" "))
      ? referenceLineBreaks(t.text, m.lines)
      : t.text;
  return {
    ...t,
    text,
    size: size / width,
    x: (m.left + m.right) / 2,
    // Canvas middle baseline is not the center of visible glyph ink.
    y: (m.top + m.bottom) / 2 + (ascent - descent) / 2 / height,
    boxWidth: Math.min(
      0.94,
      Math.max(0.15, (inkWidth - stroke) / width + 0.012),
    ),
    lineSpacing: spacing,
    outline: m.strokeWidth > 0,
    outlineWidth: m.strokeWidth || t.outlineWidth,
  };
}
export async function calibrateReferenceText(
  before: Document,
  after: Document,
  layouts: ReferenceLayout[] | undefined,
  width: number,
  height: number,
  observations?: TextObservation[],
  fittedBoxes?: ReadonlySet<string>,
) {
  if (!layouts?.length) return after;
  const ctx = document.createElement("canvas").getContext("2d")!;
  const changed = after.texts.filter(
    (t) =>
      !fittedBoxes?.has(t.id) &&
      JSON.stringify(t) !==
        JSON.stringify(before.texts.find((p) => p.id === t.id)),
  );
  await Promise.all(changed.map((t) => document.fonts.load(textFont(t, 48))));
  const ids = new Set(changed.map((t) => t.id));
  const multipleManualLayers =
    changed.filter((t) => !t.anchor && t.kind !== "caption").length > 1;
  return {
    ...after,
    texts: after.texts.map((t) => {
      if (!ids.has(t.id)) return t;
      const scope = t.kind === "caption" || t.anchor ? "captions" : "text";
      if (scope === "text" && multipleManualLayers) return t;
      let m = layouts.find((m) => m.scope === scope);
      if (m && observations?.length) {
        const target = new Set(words(m.lines.join(" "))?.split(" ") || []);
        const candidates = observations
          .filter(
            (o) =>
              Math.abs((o.top + o.bottom) / 2 - (m!.top + m!.bottom) / 2) <
              0.12,
          )
          .map((o) => ({
            o,
            score:
              (words(o.lines.join(" "))
                ?.split(" ")
                .filter((s) => target.has(s)).length || 0) /
              Math.max(1, target.size),
          }))
          .sort((a, b) => b.score - a.score || b.o.confidence - a.o.confidence);
        const matched = candidates.find((c) => c.score >= 0.65)?.o;
        if (matched) {
          const strokeWidth = matched.strokeWidth ?? m.strokeWidth;
          const rim = strokeWidth / 2;
          m = {
            ...m,
            strokeWidth,
            lines: matched.lines,
            left: Math.max(0, matched.left - rim),
            right: Math.min(1, matched.right + rim),
            top: Math.max(0, matched.top - (rim * width) / height),
            bottom: Math.min(1, matched.bottom + (rim * width) / height),
          };
        }
      }
      if (!m) return t;
      const fitted = calibratedText(ctx, t, m, width, height);
      if (scope !== "captions" || !observations?.length) return fitted;
      const region = observations.filter(
        (o) =>
          Math.abs((o.top + o.bottom) / 2 - (m!.top + m!.bottom) / 2) < 0.12,
      );
      // A short phrase's ink width is not the caption box width. Infer the
      // available line width from the other captions in that same screen region.
      fitted.boxWidth = Math.min(
        0.9,
        Math.max(
          fitted.boxWidth ?? 0.15,
          ...region.map((o) => o.right - o.left + 0.02),
        ),
      );
      const exact = region.find(
        (o) => words(o.lines.join(" ")) === words(t.text),
      );
      if (exact) fitted.text = referenceLineBreaks(t.text, exact.lines);
      else if (m.lines.length === 2 && !t.text.includes("\n")) {
        const tokens = t.text.split(/\s+/);
        if (tokens.length >= 4) {
          ctx.font = textFont(fitted, fitted.size * width);
          let best = Infinity,
            split = 0;
          for (let i = 2; i <= tokens.length - 2; i++) {
            const a = ctx.measureText(tokens.slice(0, i).join(" ")).width,
              b = ctx.measureText(tokens.slice(i).join(" ")).width;
            const score =
              Math.abs(a - b) +
              Math.max(0, Math.max(a, b) - fitted.boxWidth * width) * 4;
            if (score < best) {
              best = score;
              split = i;
            }
          }
          if (split)
            fitted.text =
              tokens.slice(0, split).join(" ") +
              "\n" +
              tokens.slice(split).join(" ");
        }
      }
      return fitted;
    }),
  };
}
