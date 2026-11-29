import test from "node:test";
import assert from "node:assert/strict";
import { scoreEventProbes } from "../scripts/lib/cut-quality-probes.mjs";

const document = {
  sources: [
    { id: "recording-a", duration: 6 },
    { id: "recording-b", duration: 5 },
  ],
  segments: [
    { sourceIndex: 0, start: 1, end: 3, speed: 2 },
    { sourceIndex: 1, start: 0, end: 2, speed: 1 },
    { sourceIndex: 0, start: 1, end: 3, speed: 1 },
  ],
};
const labels = {
  version: 1,
  annotationKind: "point-probes",
  sources: [
    { clip: 0, sourceId: "recording-a" },
    { clip: 1, sourceId: "recording-b" },
  ],
  events: [
    {
      id: "removed",
      clip: 0,
      sourceTimeSeconds: 0.5,
      categories: ["mic_wind"],
      expected: "remove",
    },
    {
      id: "repeated",
      clip: 0,
      sourceTimeSeconds: 2,
      categories: ["cough"],
      expected: "remove",
    },
    {
      id: "second-source",
      clip: 1,
      sourceTimeSeconds: 1,
      categories: ["throat_clear"],
      expected: "remove",
    },
    {
      id: "exclusive-end",
      clip: 0,
      sourceTimeSeconds: 3,
      categories: ["mic_wind"],
      expected: "remove",
    },
  ],
};

test("offline noise probes find every replay occurrence at retimed output positions without proposing cuts", () => {
  const snapshot = structuredClone({ document, labels });
  const result = scoreEventProbes(document, labels);
  assert.equal(result.labelledProbePoints, 4);
  assert.equal(result.remainingProbePoints, 2);
  assert.deepEqual(
    result.events.map((event: any) => event.outputTimes),
    [[], [0.5, 4], [2], []],
  );
  assert.deepEqual({ document, labels }, snapshot);
  assert.ok(!("cuts" in result));
});

test("regression probes reject a different recording, invalid labels and unusable timeline data", () => {
  const wrongRecording = structuredClone(labels);
  wrongRecording.sources[0].sourceId = "another-recording";
  assert.throws(
    () => scoreEventProbes(document, wrongRecording),
    /different source/,
  );
  for (const change of [
    { clip: 2 },
    { sourceTimeSeconds: -1 },
    { sourceTimeSeconds: Infinity },
    { sourceTimeSeconds: 6 },
    { expected: "keep" },
    { categories: [] },
  ]) {
    const bad = structuredClone(labels);
    Object.assign(bad.events[0], change);
    assert.throws(() => scoreEventProbes(document, bad), /Invalid evaluation/);
  }
  const bad = structuredClone(document);
  bad.segments[0].speed = 0;
  assert.throws(() => scoreEventProbes(bad, labels), /Invalid source timeline/);
});
