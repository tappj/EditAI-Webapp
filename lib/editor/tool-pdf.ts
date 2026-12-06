import { jsPDF } from "jspdf";
import { t } from "./i18n";
import type { Word } from "./model";
import { formatTime } from "./time";

export type VideoAnalysis = {
  summary: string;
  hook: string;
  highlights: string[];
};

type Report = {
  title: string;
  sources: string[];
} & (
  | { kind: "analysis"; analysis: VideoAnalysis }
  | { kind: "transcript"; words: Word[] }
);

const FONT_SIZE = 11;
const LINE_HEIGHT = 16;
const MARGIN = 52;
const INK = "#192739";
const MUTED = "#465a71";
const BLUE = "#2b5891";
// Helvetica's PDF encoding covers Western European text and common punctuation.
const standardText = /^[\u0020-\u007e\u00a0-\u00ffŒœŠšŽžŸ€–—‘’“”‚„…†‡•‰‹›™]+$/u;

function transcriptBlocks(words: Word[]) {
  const blocks: { clip: number; start: number; text: string }[] = [];
  let parts: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    parts.push(word.text.trim());
    const next = words[i + 1];
    const endOfSentence =
      parts.length >= 18 && /[.!?。！？][”’"」』)]*$/u.test(word.text);
    if (
      !next ||
      next.clip !== word.clip ||
      next.start - word.end >= 2 ||
      parts.length >= 48 ||
      endOfSentence
    ) {
      blocks.push({
        clip: word.clip,
        start: words[i - parts.length + 1].start,
        text: parts
          .join(" ")
          .replace(/\s+([,.;:!?%。，、？！：；])/gu, "$1")
          .replace(
            /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu,
            "$1",
          ),
      });
      parts = [];
    }
  }
  return blocks;
}

export async function makeToolPdf(report: Report) {
  const logo = await fetch("/brand/editai-icon-192.png")
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .catch(() => null);
  const pdf = new jsPDF({
    unit: "pt",
    format: "letter",
    compress: true,
    putOnlyUsedFonts: true,
  });
  const { width, height } = pdf.internal.pageSize;
  const column = width - 2 * MARGIN;
  const bottom = height - 63;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const words = new Intl.Segmenter(undefined, { granularity: "word" });
  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let y = 0;
  const logoBytes = logo ? new Uint8Array(logo) : null;

  function startPage() {
    if (logoBytes) {
      pdf.addImage(logoBytes, "PNG", MARGIN, 35, 22, 22, "editai-logo");
    }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(BLUE);
    pdf.text("EditAI Studio", MARGIN + (logoBytes ? 30 : 0), 49);
    y = 82;
  }

  function keepSpace(points: number) {
    if (y + points <= bottom) return;
    pdf.addPage();
    startPage();
  }

  function paragraph(
    text: string,
    size = FONT_SIZE,
    color = INK,
    bold = false,
    lineHeight = LINE_HEIGHT,
  ) {
    const style = bold ? "bold" : "normal";
    const canvasFont = `${style} ${size}px Arial, sans-serif`;
    for (const part of text.split(/\r?\n/)) {
      const content = part.trim().replace(/\s+/gu, " ");
      if (!content) continue;
      pdf.setFont("helvetica", style);
      pdf.setFontSize(size);
      let lines: string[];
      if (standardText.test(content)) {
        lines = pdf.splitTextToSize(content, column);
      } else {
        // Browsers can shape scripts unsupported by the built-in PDF font.
        // Rasterize just those lines so the rest of the document stays selectable.
        if (!context) throw Error("The PDF text renderer is unavailable.");
        context.font = canvasFont;
        const fits = (value: string) =>
          context.measureText(value.trimEnd()).width <= column;
        lines = [];
        let line = "";
        for (const { segment } of words.segment(content)) {
          if (!fits(line + segment) && line.trim()) {
            lines.push(line.trimEnd());
            line = "";
          }
          if (fits(segment)) {
            line += line ? segment : segment.trimStart();
          } else {
            for (const { segment: glyph } of graphemes.segment(segment)) {
              if (line && !fits(line + glyph)) {
                lines.push(line);
                line = "";
              }
              line += glyph;
            }
          }
        }
        if (line.trim()) lines.push(line.trimEnd());
      }
      for (const line of lines) {
        keepSpace(lineHeight);
        if (standardText.test(line)) {
          pdf.setFont("helvetica", style);
          pdf.setFontSize(size);
          pdf.setTextColor(color);
          pdf.text(line, MARGIN, y + size);
        } else {
          const scale = 3;
          canvas.width = Math.ceil(column * scale);
          canvas.height = Math.ceil(lineHeight * scale);
          context!.scale(scale, scale);
          context!.font = canvasFont;
          context!.fillStyle = color;
          context!.fillText(line, 0, size);
          pdf.addImage(
            canvas,
            "PNG",
            MARGIN,
            y,
            column,
            lineHeight,
            undefined,
            "FAST",
          );
        }
        y += lineHeight;
      }
    }
  }

  function heading(text: string) {
    keepSpace(2 * LINE_HEIGHT + 4);
    paragraph(text, 11, BLUE, true);
    y += 4;
  }

  startPage();
  pdf.setProperties({
    title: `${report.title} — ${report.sources.join(", ")}`,
    creator: "EditAI Studio",
  });
  paragraph(report.title, 28, INK, true, 36);
  y += 5;
  paragraph(t("Video"), 10, BLUE, true, 14);
  paragraph(report.sources.join(", "), 12, MUTED, false, 17);
  y += 14;
  keepSpace(24);
  pdf.setDrawColor("#d9e2ed");
  pdf.line(MARGIN, y, width - MARGIN, y);
  y += 21;

  if (report.kind === "analysis") {
    for (const [label, paragraphs] of [
      [t("Main point"), [report.analysis.summary]],
      [t("Hook"), [report.analysis.hook]],
      [
        t("Highlights"),
        report.analysis.highlights.map((highlight) => `• ${highlight}`),
      ],
    ] as const) {
      heading(label);
      for (const text of paragraphs) {
        paragraph(text);
        y += 7;
      }
      y += 11;
    }
  } else {
    let clip = -1;
    for (const block of transcriptBlocks(report.words)) {
      if (report.sources.length > 1 && clip !== block.clip) {
        keepSpace(3 * LINE_HEIGHT + 8);
        heading(report.sources[block.clip] || t("Video"));
        clip = block.clip;
      }
      keepSpace(2 * LINE_HEIGHT);
      paragraph(formatTime(block.start), 10, BLUE, true, 14);
      paragraph(block.text);
      y += 13;
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setDrawColor("#d9e2ed");
    pdf.line(MARGIN, height - 47, width - MARGIN, height - 47);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(MUTED);
    pdf.text(`${page} / ${pages}`, width - MARGIN, height - 31, {
      align: "right",
    });
  }
  return pdf.output("blob");
}
