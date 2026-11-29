// Read-only, offline comparison of saved projects. No provider requests.
// node scripts/audit-cut-quality.mjs project-or-run.json [more-runs.json ...]
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { scoreEventProbes } from "./lib/cut-quality-probes.mjs";

const paths = process.argv.slice(2);
const labelsAt = paths.indexOf("--labels");
let labels;
if (labelsAt >= 0) {
  if (!paths[labelsAt + 1])
    throw Error("--labels requires an evaluation JSON file.");
  labels = JSON.parse(await readFile(paths[labelsAt + 1], "utf8"));
  paths.splice(labelsAt, 2);
}
if (!paths.length) {
  console.error(
    "Usage: node scripts/audit-cut-quality.mjs project-or-run.json [more-runs.json ...] [--labels point-probes.json]",
  );
  process.exitCode = 1;
} else {
  const fingerprint = (value) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const reports = [];
  for (const path of paths) {
    const saved = JSON.parse(await readFile(path, "utf8"));
    const document = saved.document || saved;
    if (!Array.isArray(document.words) || !Array.isArray(document.segments))
      throw Error(`Missing source words or timeline: ${basename(path)}`);
    const selected = document.words.filter((word) =>
      document.segments.some(
        (s) =>
          s.sourceIndex === word.clip &&
          s.start <= (word.start + word.end) / 2 &&
          s.end >= (word.start + word.end) / 2,
      ),
    );
    const unanchored = document.segments.filter(
      (s) =>
        !document.words.some(
          (w) => w.clip === s.sourceIndex && w.start < s.end && w.end > s.start,
        ),
    );
    reports.push({
      file: basename(path),
      duration: document.segments.reduce(
        (n, s) => n + (s.end - s.start) / s.speed,
        0,
      ),
      segments: document.segments.length,
      shortFragments: document.segments.filter(
        (s) => (s.end - s.start) / s.speed < 0.3,
      ).length,
      // A diagnostic for inspection, NEVER an instruction to remove speech.
      unanchored: unanchored.map((s) => ({
        clip: s.sourceIndex,
        start: s.start,
        end: s.end,
      })),
      sourceWordsHash: fingerprint(document.words),
      selectedWords: selected.length,
      selectedWordsHash: fingerprint(selected.map((w) => w.id)),
      sourceIntervalsHash: fingerprint(
        document.segments.map((s) => [s.sourceIndex, s.start, s.end, s.speed]),
      ),
      quietCutVersion: document.quietCutVersion,
      ...(labels ? { eventProbes: scoreEventProbes(document, labels) } : {}),
    });
  }
  console.log(
    JSON.stringify(
      {
        notice:
          "Offline diagnostics only. Short or unanchored does not mean unwanted audio. These metrics do not certify a clean edit.",
        stableSourceWords:
          new Set(reports.map((r) => r.sourceWordsHash)).size === 1,
        selectedWordVariants: new Set(reports.map((r) => r.selectedWordsHash))
          .size,
        sourceIntervalVariants: new Set(
          reports.map((r) => r.sourceIntervalsHash),
        ).size,
        reports,
      },
      null,
      2,
    ),
  );
  // A known-noise regression is a failure, not a clean-edit claim. No media is
  // modified and no result is passed back to the production cutting pipeline.
  if (reports.some((report) => report.eventProbes?.remainingProbePoints > 0))
    process.exitCode = 2;
}
