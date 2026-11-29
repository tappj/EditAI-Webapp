import test from "node:test";
import assert from "node:assert/strict";
import { assertNoPrivateInstructions, confidentialityGuidance } from "../../lib/ai/confidentiality.ts";
import { chatInstructions } from "../../lib/ai/chat.mjs";
import { selectionInstructions } from "../../lib/ai/selection.mjs";

function privateSpan(source: string) {
  return source.replace(/\s+/gu, " ").split(" ").slice(20, 80).join(" ");
}
test("long actual private prompt echoes are rejected in every nested output field", () => {
  for (const source of [chatInstructions, selectionInstructions, confidentialityGuidance]) {
    const span = privateSpan(source);
    assert.ok(span.length > 160);
    const value = { message: "Added captions.", operations: [{ text: span.replace(/ /g, "\n  ") }] };
    assert.throws(() => assertNoPrivateInstructions(value, source), (error: any) => {
      assert.equal(error.status, 502);
      assert.equal(error.message, "EditAI couldn’t complete that edit. Your timeline is unchanged. Please try again.");
      assert.ok(!error.message.includes(span));
      assert.ok(!error.stack.includes(span));
      return true;
    });
  }
});
test("ordinary operation messages, complete speech captions and public schema text are allowed", () => {
  const captions = "Today I want to show you how we plan our week together. First we choose the things that matter most, then we make time to rest, learn and spend a little time outdoors. A steady routine can help us notice what we need without rushing through each day.";
  const schemaDescription = "The public editor accepts JSON operations with exact source identifiers, start and end times, text styling and original source word anchors. These fields describe a public edit contract. They are not hidden system instructions and may be discussed with a contributor when needed.";
  const output = { message: "Added captions and your title.", generateCaptions: true,
    captionPhrases: [{ firstWord: "source:0", lastWord: "source:55", text: captions }],
    operations: [{ kind: "addText", text: "A calmer week", target: null }],
    publicExplanation: schemaDescription };
  assert.doesNotThrow(() => assertNoPrivateInstructions(output, chatInstructions));
  assert.doesNotThrow(() => assertNoPrivateInstructions(output, selectionInstructions));
  const cyclic: any = { message: "Done." }; cyclic.self = cyclic;
  assert.doesNotThrow(() => assertNoPrivateInstructions(cyclic, chatInstructions));
});
