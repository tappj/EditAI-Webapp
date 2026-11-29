import test from "node:test";
import assert from "node:assert/strict";
import { modelReferenceData } from "../../lib/ai/chat.mjs";
import { deliveryWarnings, selectionInstructions } from "../../lib/ai/selection.mjs";
import { runSelection } from "../../lib/ai/editorial.mjs";

test("an isolated repeated word does not spend an extra review call or cause automatic deletion", async () => {
  const words = ["Please", "check,", "check,", "before", "leaving."].map(
    (text, i) => ({
      id: String(i),
      clip: 0,
      start: i * 0.7,
      end: i * 0.7 + 0.3,
      text,
    }),
  );
  let calls = 0;
  const plan = await runSelection(words, async () =>
    ++calls < 3
      ? { keeps: [{ firstWord: "0", lastWord: "4" }] }
      : {
          cuts: [
            {
              firstWord: "1",
              lastWord: "1",
              replacementFirstWord: "2",
              replacementLastWord: "2",
              kind: "retake",
              reason: "Repeated delivery",
              confidence: 0.95,
            },
          ],
        },
  );
  assert.equal(calls, 2);
  assert.equal(plan.cuts.length, 0);
});

test("reference image selection preserves whole-video coverage, strong motion evidence, calibration and numeric measurements", () => {
  const frames = [
    ...Array.from({ length: 8 }, (_, i) => ({
      role: "detail",
      timeSeconds: i,
      base64JPEG: "frame" + i,
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      role: "motion",
      timeSeconds: i,
      repeatTransitions: i === 3 ? 5 : 0,
      base64JPEG: "motion" + i,
    })),
    { role: "fontGuide", base64JPEG: "guide", timeSeconds: null },
  ];
  const data = {
    reference: {
      frames,
      temporal: { sceneChangeCandidates: [] },
      audio: { quietWindows: [{ start: 1, end: 2 }] },
    },
  };
  const selected = modelReferenceData(data);
  assert.ok(selected.reference.frames.length <= 10);
  assert.ok(selected.reference.frames.includes(frames[0]));
  assert.ok(selected.reference.frames.includes(frames[7]));
  assert.ok(selected.reference.frames.includes(frames[11]));
  assert.ok(selected.reference.frames.includes(frames[16]));
  assert.equal(selected.reference.audio, data.reference.audio);
  assert.equal(data.reference.frames.length, 17);
});

test("hesitated repeated words are review evidence rather than automatic deletions, without global topic examples", () => {
  const words = [
    { id: "a", clip: 0, start: 0, end: 0.3, text: "Bring" },
    { id: "b", clip: 0, start: 0.8, end: 1.1, text: "bring" },
    { id: "c", clip: 0, start: 1.1, end: 1.5, text: "water." },
  ];
  assert.ok(
    deliveryWarnings({ cuts: [] }, words).some((w) =>
      /Repeated word/.test(w.issue),
    ),
  );
  assert.equal(words.length, 3);
  assert.ok(!selectionInstructions.includes("REFERENCE OUTPUT EXAMPLES"));
});
