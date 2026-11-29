import test from "node:test";
import assert from "node:assert/strict";
import {deliveryWarnings} from "../../lib/ai/selection.mjs";

test("abandoned transfer launch is flagged without requiring a pause or apology", async () => {
  const { deliveryWarnings } = await import("../../lib/ai/selection.mjs");
  const text = [
    "don't",
    "know",
    "how",
    "to",
    "transfer-",
    "if",
    "you",
    "don't",
    "know",
    "how",
    "transferring",
    "works",
  ];
  const words = text.map((text, i) => ({
    id: String(i),
    clip: 0,
    start: i * 0.15,
    end: i * 0.15 + 0.14,
    text,
  }));
  const warnings = deliveryWarnings({ cuts: [] }, words);
  assert.ok(
    warnings.some((w) => w.word === "4" && /restart|Unfinished/.test(w.issue)),
  );
});

test("hesitated repeated words are review evidence rather than automatic deletions", () => {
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
});
