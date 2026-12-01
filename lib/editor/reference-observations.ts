import { measuredOutline } from "./reference-outline.ts";
export type TextObservation = {
  time: number | null;
  lines: string[];
  lineCenters?: number[];
  left: number;
  top: number;
  right: number;
  bottom: number;
  confidence: number;
  strokeWidth?: number;
};
type Line = {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};
const clockText = (text: string) =>
  /^\s*\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?(?:\s*[-–—]\s*\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?)?\s*$/i.test(
    text,
  );
/** Geometry evidence, not an instruction or target transcript. OCR is local and
 * optional; unsupported scripts/uncertain detections retain the vision fallback. */
export function observedTextGroups(
  lines: Line[],
  width: number,
  height: number,
  time: number | null,
): TextObservation[] {
  const groups: Line[][] = [];
  for (const line of lines
    .filter(
      (l) =>
        l.confidence >= 70 &&
        ((l.text.match(/\p{L}/gu)?.length || 0) >= 3 || clockText(l.text)) &&
        l.text.length <= 120,
    )
    .sort((a, b) => a.bbox.y0 - b.bbox.y0)) {
    const p = groups.at(-1)?.at(-1),
      h = line.bbox.y1 - line.bbox.y0;
    if (h < height * 0.006 || h > height * 0.18) continue;
    const overlap = p
      ? Math.min(p.bbox.x1, line.bbox.x1) - Math.max(p.bbox.x0, line.bbox.x0)
      : 0;
    if (
      p &&
      !clockText(p.text) &&
      !clockText(line.text) &&
      Math.min(h, p.bbox.y1 - p.bbox.y0) >=
        0.62 * Math.max(h, p.bbox.y1 - p.bbox.y0) &&
      line.bbox.y0 >= p.bbox.y1 &&
      line.bbox.y0 - p.bbox.y1 <= Math.max(h, p.bbox.y1 - p.bbox.y0) * 0.9 &&
      overlap >
        Math.min(line.bbox.x1 - line.bbox.x0, p.bbox.x1 - p.bbox.x0) * 0.3 &&
      groups.at(-1)!.length < 4
    )
      groups.at(-1)!.push(line);
    else groups.push([line]);
  }
  return groups.map((g) => ({
    time,
    lines: g.map((l) => l.text.trim()),
    ...(g.length > 1
      ? {
          lineCenters: g.map((l) => (l.bbox.y0 + l.bbox.y1) / (2 * height)),
        }
      : {}),
    left: Math.min(...g.map((l) => l.bbox.x0)) / width,
    top: Math.min(...g.map((l) => l.bbox.y0)) / height,
    right: Math.max(...g.map((l) => l.bbox.x1)) / width,
    bottom: Math.max(...g.map((l) => l.bbox.y1)) / height,
    confidence: Math.min(...g.map((l) => l.confidence)),
  }));
}
export async function referenceTextObservations(
  frames: { base64JPEG: string; timeSeconds: number | null; role?: string }[],
) {
  const details = frames.filter(
    (f) => f.role !== "motion" && f.role !== "fontGuide",
  );
  if (!details.length) return [];
  const settledIntro = details.find(
    (frame) =>
      frame.timeSeconds !== null &&
      frame.timeSeconds >= 1.5 &&
      frame.timeSeconds <= 2,
  );
  const count = Math.min(details.length, settledIntro ? 5 : 4);
  const selected = [
    ...new Set(
      Array.from(
        { length: count },
        (_, i) =>
          details[
            Math.round((i * (details.length - 1)) / Math.max(1, count - 1))
          ],
      ),
    ),
  ];
  if (settledIntro && !selected.includes(settledIntro))
    selected.push(settledIntro);
  selected.sort((a, b) => (a.timeSeconds ?? 0) - (b.timeSeconds ?? 0));
  let worker: import("tesseract.js").Worker | undefined;
  try {
    const { createWorker, PSM } = await import("tesseract.js");
    worker = await createWorker("eng", 1, {
      workerPath: location.origin + "/ocr/worker.min.js",
      corePath: location.origin + "/ocr",
      langPath: location.origin + "/ocr",
      workerBlobURL: false,
      cacheMethod: "none",
      errorHandler: () => {},
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const observations: TextObservation[] = [];
    for (const frame of selected) {
      const image = new Image();
      image.src = "data:image/jpeg;base64," + frame.base64JPEG;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const original = data.data.slice();
      // Isolate light lettering from its dark stroke/background. This prevents
      // outlined social text being merged into the filmed scene by OCR.
      for (let i = 0; i < data.data.length; i += 4) {
        const a = data.data[i],
          b = data.data[i + 1],
          c = data.data[i + 2];
        const value =
          Math.min(a, b, c) > 185 && Math.max(a, b, c) - Math.min(a, b, c) < 85
            ? 0
            : 255;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = value;
      }
      ctx.putImageData(data, 0, 0);
      const read = async (source = canvas, offsetY = 0) => {
        const { data } = await worker!.recognize(
          source.toDataURL("image/png"),
          {},
          { blocks: true, text: true },
        );
        return observedTextGroups(
          (
            data.blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) ||
            []
          ).map((line) => ({
            ...line,
            bbox: {
              ...line.bbox,
              y0: line.bbox.y0 + offsetY,
              y1: line.bbox.y1 + offsetY,
            },
          })),
          canvas.width,
          canvas.height,
          frame.timeSeconds,
        );
      };
      const masked = await read();
      ctx.drawImage(image, 0, 0);
      const originalGroups = await read();
      let upperGroups: TextObservation[] = [];
      if (frame === settledIntro) {
        // Read small white labels independently of nearby colorful titles.
        const upper = document.createElement("canvas");
        const top = Math.round(canvas.height * 0.1);
        upper.width = canvas.width;
        upper.height = Math.round(canvas.height * 0.35);
        const upperContext = upper.getContext("2d")!;
        upperContext.drawImage(image, 0, -top);
        const label = upperContext.getImageData(0, 0, upper.width, upper.height);
        for (let i = 0; i < label.data.length; i += 4) {
          const [r, g, b] = [label.data[i], label.data[i + 1], label.data[i + 2]];
          const min = Math.min(r, g, b);
          const value = min > 170 && Math.max(r, g, b) - min < 40 ? 0 : 255;
          label.data[i] = label.data[i + 1] = label.data[i + 2] = value;
        }
        upperContext.putImageData(label, 0, 0);
        upperGroups = await read(upper, top);
      }
      const groups = [...masked, ...originalGroups, ...upperGroups]
        .sort((a, b) => b.confidence - a.confidence)
        .filter(
          (group, index, items) =>
            !items
              .slice(0, index)
              .some(
                (other) =>
                  group.lines.join(" ").toLowerCase() ===
                    other.lines.join(" ").toLowerCase() &&
                  Math.abs(group.left - other.left) +
                    Math.abs(group.top - other.top) <
                    0.035,
              ),
        );
      observations.push(
        ...groups.map((g) => ({
          ...g,
          strokeWidth: measuredOutline(original, canvas.width, canvas.height, {
            x0: Math.floor(g.left * canvas.width),
            x1: Math.ceil(g.right * canvas.width),
            y0: Math.floor(g.top * canvas.height),
            y1: Math.ceil(g.bottom * canvas.height),
          }),
        })),
      );
    }
    return observations.slice(0, 32);
  } catch {
    return [];
  } finally {
    await worker?.terminate().catch(() => {});
  }
}
