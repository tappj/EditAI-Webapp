import test from "node:test";
import assert from "node:assert/strict";
import {
  finalQuietCuts,
  recordSpeechRegions,
  requireAudioAnalysis,
  type AudioRange,
} from "../lib/editor/audio-final-check.ts";
import {
  newDocument,
  newSegment,
  applyAutomaticCuts,
  captions,
  validate,
  type Document,
} from "../lib/editor/model.ts";
import { removeUnusedSource } from "../lib/editor/library.ts";
import { isolatedAudioEvents } from "../lib/editor/throat-clears.ts";

test("acoustic classification receives isolated sounds outside protected words", () => {
  const samples = new Float32Array(16000 * 2);
  samples.fill(0.12, 16000 * 0.36, 16000 * 0.62);
  samples.fill(0.12, 16000 * 1.1, 16000 * 1.42);
  const words = [{ start: 0.64, end: 0.85 }];
  assert.deepEqual(isolatedAudioEvents(samples, 16000, words), [
    { start: 1.1, end: 1.42 },
  ]);
  assert.deepEqual(isolatedAudioEvents(samples, 16000, []), []);
});

test("automatic cuts discard a sub-second tail between a rejected take and a measured noise cut", () => {
  const doc = fixture(9);
  doc.quietCutVersion = 9;
  doc.words = [
    { id: "first", clip: 0, start: 1, end: 1.3, text: "First." },
    { id: "rejected", clip: 0, start: 4.2, end: 4.36, text: "Wrong-" },
    { id: "last", clip: 0, start: 6, end: 6.3, text: "Next." },
  ];
  doc.wordAudioBounds = { rejected: { start: 4.15, end: 4.555 } };
  doc.speechRegions = [{ clip: 0, start: 3.952, end: 4.72 }];
  doc.quietCuts = [{ clip: 0, start: 4.715, end: 5.6 }];
  const result = applyAutomaticCuts(doc, [
    { clip: 0, start: 2.8, end: 4.36 },
    ...doc.quietCuts,
  ]);
  assert.ok(!result.segments.some((s) => s.start < 5.6 && s.end > 4.5));
  assert.ok(covers(result, 1, 1.3));
  assert.ok(covers(result, 6, 6.3));
  assert.ok(result.segments.every((s) => (s.end - s.start) / s.speed >= 1));
});

test("a short independent utterance gets enough source context without restoring the rejected word", () => {
  const doc = fixture(6);
  doc.quietCutVersion = 9;
  doc.words = [
    { id: "no", clip: 0, start: 0.08, end: 0.15, text: "No." },
    { id: "rejected", clip: 0, start: 1.4, end: 1.8, text: "Wrong" },
    { id: "next", clip: 0, start: 4.3, end: 4.6, text: "Next." },
  ];
  doc.speechRegions = [{ clip: 0, start: 0.045, end: 0.18 }];
  const result = applyAutomaticCuts(doc, [{ clip: 0, start: 0.3, end: 4 }]);
  assert.ok(covers(result, 0.045, 0.18));
  assert.ok(!result.segments.some((s) => s.start < 1.8 && s.end > 1.4));
  assert.ok(result.segments.every((s) => (s.end - s.start) / s.speed >= 1));
});

test("one-shot editing drops isolated connectors and starts captions at the complete next phrase", () => {
  for (const [connector, nextWord, stalled] of [
    ["So,", "If", false],
    ["and", "Then", true],
  ] as const) {
    const doc = fixture(9);
    doc.quietCutVersion = 9;
    doc.words = [
      { id: "prior", clip: 0, start: 1.6, end: 1.9, text: "Finished." },
      {
        id: "connector",
        clip: 0,
        start: stalled ? 1.95 : 3.1,
        end: stalled ? 2.1 : 3.25,
        text: connector,
      },
      { id: "next", clip: 0, start: 5.05, end: 5.2, text: nextWord },
      { id: "you", clip: 0, start: 5.2, end: 5.3, text: "you" },
      { id: "know", clip: 0, start: 5.3, end: 5.6, text: "know." },
    ];
    doc.speechRegions = [{ clip: 0, start: 3.08, end: 3.28 }];
    doc.quietCuts = [
      { clip: 0, start: 2.2, end: 3.05 },
      { clip: 0, start: 3.3, end: 5 },
    ];
    const result = captions(applyAutomaticCuts(doc, doc.quietCuts));
    assert.deepEqual(result.segments.map(({ start, end }) => [start, end]), [
      [0, 2.2],
      [5, 9],
    ]);
    assert.deepEqual(result.texts.map(({ text }) => text), [
      "Finished.",
      nextWord + " you know.",
    ]);
    assert.deepEqual(result.words, doc.words);
  }
});

test("caption generation assigns a word that straddles a split to one clip only", () => {
  const doc = fixture(5);
  doc.segments = [
    { ...doc.segments[0], end: 2 },
    { ...newSegment(0, 5), start: 2 },
  ];
  doc.words = [{ id: "cut-and", clip: 0, start: 1.97, end: 2.21, text: "and" }];
  const out = captions(doc, "single");
  assert.equal(out.texts.length, 1);
  assert.equal(out.texts[0].anchor?.segmentId, doc.segments[1].id);
  assert.equal(out.texts[0].start, 2);
});

test("first cuts require completed audio analysis, including on recovery", () => {
  const doc = fixture();
  for (const version of [undefined, 0, 7]) {
    doc.quietCutVersion = version;
    assert.throws(
      () => requireAudioAnalysis(doc, 8),
      { message: /transcript is saved/, status: 503 },
    );
  }
  doc.quietCutVersion = 8;
  assert.doesNotThrow(() => requireAudioAnalysis(doc, 8));
});

test("rejected take edges remove measured phonetic tails instead of preserving speech-shaped micro-clips", () => {
  const doc = fixture(3);
  doc.words = [
    { id: "keep-left", clip: 0, start: 0.1, end: 0.6, text: "Hello." },
    { id: "reject", clip: 0, start: 1, end: 1.4, text: "Mis-" },
    { id: "keep-right", clip: 0, start: 2, end: 2.5, text: "Welcome." },
  ];
  doc.quietCutVersion = 8;
  doc.wordAudioBounds = { reject: { start: 0.92, end: 1.48 } };
  doc.speechRegions = [{ clip: 0, start: 0.9, end: 1.5 }];
  doc.quietCuts = [
    { clip: 0, start: 0.7, end: 0.9 },
    { clip: 0, start: 1.52, end: 1.9 },
  ];
  const original = structuredClone(doc);
  const result = applyAutomaticCuts(doc, [
    ...doc.quietCuts,
    { clip: 0, start: 1, end: 1.4 },
  ]);
  assert.ok(!result.segments.some((s) => s.start < 1.5 && s.end > 0.9));
  assert.ok(covers(result, 0.1, 0.6));
  assert.ok(covers(result, 2, 2.5));
  assert.deepEqual(result.words, original.words);
  assert.deepEqual(doc, original);
});

test("rejected take expansion protects neighboring quiet words and independent ASR omissions", () => {
  const doc = fixture(3);
  doc.words = [
    { id: "short-no", clip: 0, start: 0.55, end: 0.75, text: "No." },
    { id: "reject", clip: 0, start: 1, end: 1.4, text: "Wrong" },
    { id: "quiet-word", clip: 0, start: 1.6, end: 1.8, text: "never" },
  ];
  doc.quietCutVersion = 8;
  doc.wordAudioBounds = {
    "short-no": { start: 0.53, end: 0.89 },
    reject: { start: 0.8, end: 1.6 },
    "quiet-word": { start: 1.48, end: 1.82 },
  };
  doc.speechRegions = [{ clip: 0, start: 0.91, end: 0.97 }];
  const result = applyAutomaticCuts(doc, [{ clip: 0, start: 1, end: 1.4 }]);
  assert.ok(covers(result, 0.53, 0.89));
  assert.ok(covers(result, 0.91, 0.97));
  assert.ok(covers(result, 1.48, 1.82));
  assert.deepEqual(result.words, doc.words);
});

test("a rejected region's edge padding cannot cross a separate short speech detection", () => {
  const doc = fixture(3);
  doc.words.push({id: "rejected", clip: 0, start: 1, end: 1.4, text: "Wrong"});
  doc.words.sort((a, b) => a.start - b.start);
  doc.quietCutVersion = 8;
  doc.wordAudioBounds = {rejected: {start: 0.8, end: 1.6}};
  doc.speechRegions = [
    {clip: 0, start: 0.85, end: 0.94},
    {clip: 0, start: 0.95, end: 1.5},
    {clip: 0, start: 1.51, end: 1.65},
  ];
  for (const regions of [doc.speechRegions, [...doc.speechRegions].reverse()]) {
    doc.speechRegions = regions;
    const result = applyAutomaticCuts(doc, [{clip: 0, start: 1, end: 1.4}]);
    assert.ok(covers(result, 0.85, 0.94));
    assert.ok(covers(result, 1.51, 1.65));
  }
});

function fixture(length = 6) {
  const doc = newDocument();
  doc.sources = [
    {
      id: crypto.randomUUID(),
      name: "source.mp4",
      duration: length,
      width: 320,
      height: 180,
      kind: "video",
      mime: "video/mp4",
    },
  ];
  doc.segments = [newSegment(0, length)];
  doc.words = [
    { id: "stable-first", clip: 0, start: 0.2, end: 0.7, text: "Hello" },
    {
      id: "stable-last",
      clip: 0,
      start: length - 0.8,
      end: length - 0.3,
      text: "again.",
    },
  ];
  return doc;
}

function rangesClose(actual: AudioRange[], expected: AudioRange[]) {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index++) {
    assert.ok(
      Math.abs(actual[index].start - expected[index].start) < 1e-9,
      `Unexpected cut start at ${index}`,
    );
    assert.ok(
      Math.abs(actual[index].end - expected[index].end) < 1e-9,
      `Unexpected cut end at ${index}`,
    );
  }
}

function covers(doc: Document, start: number, end: number, clip = 0) {
  return doc.segments.some(
    (segment) =>
      segment.sourceIndex === clip &&
      segment.start <= start + 1e-9 &&
      segment.end >= end - 1e-9,
  );
}

test("final acoustic verification subtracts the whole timed-word and independent-speech union without changing inputs", () => {
  const candidates = [
    { start: 3, end: 8 },
    { start: -2, end: 4 },
    { start: 9, end: 12 },
    { start: 2, end: 2 },
    { start: NaN, end: 4 },
  ];
  const words = [
    { start: 1, end: 2 },
    { start: 5.35, end: 6 },
  ];
  const independentlyDetected = [
    { start: 1.8, end: 2.5 },
    { start: 5, end: 5.4 },
    { start: 9.8, end: 10.4 },
  ];
  const protectedRanges = [...words, ...independentlyDetected];
  const before = structuredClone({ candidates, protectedRanges });
  const cuts = finalQuietCuts(10, candidates, protectedRanges);
  rangesClose(cuts, [
    { start: 0, end: 0.94 },
    { start: 2.56, end: 4.94 },
    { start: 6.06, end: 8 },
    { start: 9, end: 9.74 },
  ]);
  for (const cut of cuts) {
    assert.ok(cut.start >= 0 && cut.end <= 10);
    for (const span of protectedRanges)
      assert.ok(
        cut.end <= span.start || cut.start >= span.end,
        "A quiet cut must not overlap either speech detector or a timed word",
      );
  }
  assert.deepEqual({ candidates, protectedRanges }, before);
});

test("missing transcript or VAD evidence never creates quiet candidates and tiny residual gaps stay intact", () => {
  assert.deepEqual(finalQuietCuts(5, [], []), []);
  assert.deepEqual(finalQuietCuts(5, [], [{ start: 1, end: 2 }]), []);
  assert.deepEqual(
    finalQuietCuts(1, [{ start: 0, end: 1 }], [{ start: 0.21, end: 0.8 }]),
    [],
  );
  assert.deepEqual(
    finalQuietCuts(5, [{ start: 0, end: 5 }], [{ start: -1, end: 6 }]),
    [],
  );
  for (const length of [0, -1, NaN, Infinity])
    assert.deepEqual(finalQuietCuts(length, [{ start: 0, end: 5 }], []), []);
});

test("low-level speech omitted by ASR survives quiet cuts and subsequent measured word-edge trims", () => {
  const doc = fixture(3);
  doc.words = [
    {
      id: "stable-recognized-word",
      clip: 0,
      start: 0.8,
      end: 1.0,
      text: "Yes",
    },
  ];
  doc.quietCutVersion = 7;
  doc.wordAudioBounds = {
    "stable-recognized-word": { start: 0.85, end: 1.02 },
  };
  doc.speechRegions = [
    { clip: 0, start: 0.2, end: 0.35 },
    { clip: 0, start: 1.4, end: 1.55 },
  ];
  const quiet = finalQuietCuts(
    3,
    [
      { start: 0, end: 0.7 },
      { start: 1.2, end: 3 },
    ],
    [...doc.words, ...doc.speechRegions],
  );
  doc.quietCuts = quiet.map((cut) => ({ clip: 0, ...cut }));
  const original = structuredClone(doc);
  const result = applyAutomaticCuts(doc, doc.quietCuts);
  assert.ok(
    covers(result, 0.2, 0.35),
    "Speech preceding the first recognized word must survive",
  );
  assert.ok(
    covers(result, 1.4, 1.55),
    "Speech following the last recognized word must survive",
  );
  assert.ok(covers(result, 0.85, 1.0));
  assert.deepEqual(result.words, original.words);
  assert.deepEqual(result.speechRegions, original.speechRegions);
  assert.deepEqual(doc, original);
});

test("independent speech protects a captionless short island even when cached quiet evidence overlaps it", () => {
  const doc = fixture();
  const cuts = [
    { clip: 0, start: 1.3, end: 2 },
    { clip: 0, start: 2.18, end: 4.8 },
  ];
  doc.quietCutVersion = 7;
  doc.quietCuts = [{ clip: 0, start: 2, end: 2.18 }];
  doc.speechRegions = [{ clip: 0, start: 2.02, end: 2.15 }];
  const original = structuredClone(doc);
  const result = applyAutomaticCuts(doc, cuts);
  assert.ok(covers(result, 2.02, 2.15));
  assert.ok(
    result.segments.some(
      (segment) => segment.start === 2 && segment.end === 2.18,
    ),
  );
  assert.deepEqual(
    result.words.map((word) => word.id),
    ["stable-first", "stable-last"],
  );
  assert.deepEqual(doc, original);
});

test("captionless short islands require complete measured quiet coverage to authorize removal", () => {
  const cuts = [
    { clip: 0, start: 1.3, end: 2 },
    { clip: 0, start: 2.18, end: 4.8 },
  ];
  for (const speechRegions of [undefined, []]) {
    for (const quietCuts of [
      undefined,
      [],
      [{ clip: 0, start: 2, end: 2.1 }],
    ]) {
      const doc = fixture();
      doc.quietCutVersion = 7;
      doc.speechRegions = speechRegions;
      doc.quietCuts = quietCuts;
      const result = applyAutomaticCuts(doc, cuts);
      assert.ok(
        covers(result, 2, 2.18),
        "No VAD match or incomplete quiet coverage is not proof of silence",
      );
    }
  }
  const confirmed = fixture();
  confirmed.quietCutVersion = 7;
  confirmed.speechRegions = [];
  confirmed.quietCuts = [{ clip: 0, start: 2, end: 2.18 }];
  const result = applyAutomaticCuts(confirmed, cuts);
  assert.ok(
    !result.segments.some((segment) => segment.start < 2.18 && segment.end > 2),
  );
  assert.deepEqual(result.words, confirmed.words);
});

test("recorded speech regions preserve chunk source offsets, merge overlaps and retain other clips", () => {
  const doc = fixture();
  doc.sources.push({
    ...doc.sources[0],
    id: crypto.randomUUID(),
    name: "long-source.mp4",
    duration: 240,
  });
  doc.speechRegions = [{ clip: 0, start: 0.2, end: 0.5 }];
  const ranges = [
    { start: 100.5, end: 101 },
    { start: 100.8, end: 101.7 },
    { start: -1, end: 0.2 },
    { start: 239.8, end: 245 },
  ];
  const originalRanges = structuredClone(ranges);
  const originalWords = structuredClone(doc.words);
  recordSpeechRegions(doc, 1, ranges);
  recordSpeechRegions(doc, 1, [{ start: 101.6, end: 102.2 }]);
  assert.deepEqual(doc.speechRegions, [
    { clip: 0, start: 0.2, end: 0.5 },
    { clip: 1, start: 0, end: 0.2 },
    { clip: 1, start: 100.5, end: 102.2 },
    { clip: 1, start: 239.8, end: 240 },
  ]);
  const recorded = structuredClone(doc.speechRegions);
  recordSpeechRegions(doc, 1, undefined);
  recordSpeechRegions(doc, 1, []);
  recordSpeechRegions(doc, 2, [{ start: 0, end: 1 }]);
  assert.deepEqual(doc.speechRegions, recorded);
  assert.deepEqual(ranges, originalRanges);
  assert.deepEqual(doc.words, originalWords);
  assert.deepEqual(
    validate(JSON.parse(JSON.stringify(doc))).speechRegions,
    recorded,
  );
});

test("project validation rejects malformed or non-source-anchored speech evidence", () => {
  const base = fixture();
  assert.doesNotThrow(() => validate(base));
  for (const regions of [
    null,
    {},
    [null],
    [{ clip: 0.5, start: 0, end: 1 }],
    [{ clip: -1, start: 0, end: 1 }],
    [{ clip: 1, start: 0, end: 1 }],
    [{ clip: 0, start: -0.1, end: 1 }],
    [{ clip: 0, start: 5, end: 6.2 }],
    [{ clip: 0, start: 1, end: 1 }],
    [{ clip: 0, start: 2, end: 1 }],
    [{ clip: 0, start: NaN, end: 1 }],
    [{ clip: 0, start: 0, end: Infinity }],
    [{ clip: 0, end: 1 }],
  ]) {
    const doc = structuredClone(base);
    doc.speechRegions = regions as Document["speechRegions"];
    assert.throws(() => validate(doc), /speech/i);
  }
  base.speechRegions = [{ clip: 0, start: 0, end: 6 }];
  assert.doesNotThrow(() => validate(base));
});

test("removing unused media remaps speech evidence without rewriting surviving word identities", () => {
  const doc = fixture();
  doc.sources.push({
    ...doc.sources[0],
    id: crypto.randomUUID(),
    name: "kept.mp4",
  });
  doc.sources.push({
    ...doc.sources[0],
    id: crypto.randomUUID(),
    name: "later.mp4",
  });
  doc.segments[0].sourceIndex = 1;
  doc.words = [
    {
      id: "removed-original-id",
      clip: 0,
      start: 0.2,
      end: 0.5,
      text: "unused",
    },
    { id: "kept-original-id", clip: 1, start: 0.2, end: 0.5, text: "Hello" },
    { id: "later-original-id", clip: 2, start: 1, end: 1.3, text: "later" },
  ];
  doc.speechRegions = [
    { clip: 0, start: 0.1, end: 0.6 },
    { clip: 1, start: 0.1, end: 0.6 },
    { clip: 2, start: 0.9, end: 1.4 },
  ];
  const original = structuredClone(doc);
  const result = removeUnusedSource(doc, 0);
  assert.deepEqual(result.speechRegions, [
    { clip: 0, start: 0.1, end: 0.6 },
    { clip: 1, start: 0.9, end: 1.4 },
  ]);
  assert.deepEqual(
    result.words.map((word) => ({ id: word.id, clip: word.clip })),
    [
      { id: "kept-original-id", clip: 0 },
      { id: "later-original-id", clip: 1 },
    ],
  );
  assert.equal(result.segments[0].sourceIndex, 0);
  assert.deepEqual(doc, original);
});

test("short islands with only a rejected word tail and trailing silence are removed", () => {
  const doc = fixture();
  doc.quietCutVersion = 9;
  doc.words.splice(1, 0, {
    id: "rejected-tail", clip: 0, start: 1.4, end: 2.0, text: "Wrong."
  });
  const rejected = { clip: 0, start: 1.4, end: 2.0 };
  doc.quietCuts = [{ clip: 0, start: 2.31, end: 5.1 }];
  doc.speechRegions = [{ clip: 0, start: 1.4, end: 2.14 }];
  const result = applyAutomaticCuts(doc, [rejected, ...doc.quietCuts]);
  assert.ok(!result.segments.some((segment) => segment.start >= 2 && segment.end <= 2.31));
  assert.deepEqual(result.words, doc.words);

  doc.speechRegions.push({ clip: 0, start: 2.17, end: 2.30 });
  const protectedSpeech = applyAutomaticCuts(doc, [rejected, ...doc.quietCuts]);
  assert.ok(covers(protectedSpeech, 2.17, 2.30));
});

test("a falsely early timestamp cannot protect a rejected subsecond fragment", () => {
  const doc = fixture(8);
  doc.quietCutVersion = 11;
  doc.words = [
    { id: "one", clip: 0, start: 1.0, end: 1.4, text: "First" },
    { id: "rejected", clip: 0, start: 2.0, end: 2.65, text: "Start" },
    { id: "next", clip: 0, start: 2.65, end: 3.7, text: "Next" },
  ];
  doc.wordAudioBounds = { next: { start: 3.22, end: 3.76, leadingSpeech: true } };
  doc.speechRegions = [
    { clip: 0, start: 2.11, end: 2.73 },
    { clip: 0, start: 3.25, end: 3.75 },
  ];
  doc.quietCuts = [{ clip: 0, start: 2.8, end: 3.22 }];
  const edited = applyAutomaticCuts(doc, [{ clip: 0, start: 2, end: 2.65 }, ...doc.quietCuts]);
  assert.ok(!edited.segments.some((segment) => segment.start >= 2.65 && segment.end <= 2.8));
  assert.ok(covers(edited, 3.25, 3.7));
  assert.deepEqual(edited.words, doc.words);
});

test("a complete short ending can borrow measured quiet to reach one second", () => {
  const doc = fixture(8);
  doc.quietCutVersion = 11;
  doc.words = [
    { id: "one", clip: 0, start: 1, end: 1.5, text: "First" },
    { id: "rejected", clip: 0, start: 3, end: 6.5, text: "Wrong" },
    { id: "last", clip: 0, start: 6.72, end: 7.52, text: "Ending." },
  ];
  doc.quietCuts = [{ clip: 0, start: 7.56, end: 7.98 }];
  doc.speechRegions = [{ clip: 0, start: 6.72, end: 7.52 }];
  const edited = applyAutomaticCuts(doc, [{ clip: 0, start: 2, end: 6.68 }, ...doc.quietCuts]);
  assert.ok(covers(edited, 6.72, 7.52));
  assert.ok(edited.segments.at(-1)!.end - edited.segments.at(-1)!.start >= 1 - 1e-6);
  assert.ok(!edited.segments.some((segment) => segment.start < 6.5 && segment.end > 3));
});
