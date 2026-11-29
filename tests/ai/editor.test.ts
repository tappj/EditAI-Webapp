import test from "node:test";
import assert from "node:assert/strict";

test("a surviving flagged restart gets a scoped review with retained replacement evidence", async () => {
  const { runSelection } = await import("../../lib/ai/editorial.mjs");
  const { selectedWords } = await import("../../lib/ai/selection.mjs");
  const text = [
    "Don't",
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
    "you",
    "can",
    "apply",
    "today.",
  ];
  const words = text.map((text, i) => ({
    id: String(i),
    clip: 0,
    start: i * 0.2,
    end: i * 0.2 + 0.15,
    text,
  }));
  let calls = 0;
  const plan = await runSelection(
    words,
    async (_prompt: string, data: { contexts: { boundary: string }[] }) => {
      calls++;
      if (calls < 3) return { keeps: [{ firstWord: "0", lastWord: "15" }] };
      assert.ok(data.contexts.some((c) => c.boundary === "4"));
      return {
        cuts: [
          {
            firstWord: "0",
            lastWord: "4",
            replacementFirstWord: "5",
            replacementLastWord: "15",
            kind: "falseStart",
            confidence: 0.98,
            reason: "Abandoned launch replaced by the complete conditional",
          },
        ],
      };
    },
  );
  assert.equal(calls, 3);
  assert.equal(selectedWords(plan, words)[0].id, "5");
  assert.equal(words[0].id, "0");
});
