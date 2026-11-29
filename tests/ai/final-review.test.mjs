import test from "node:test";
import assert from "node:assert/strict";
import { runSelection } from "../../lib/ai/editorial.mjs";
import { selectedWords, selectionPlan, deliveryWarnings } from "../../lib/ai/selection.mjs";
import { finalReview, finalReviewInput, applyFinalReview, finalReviewSchema, FINAL_REVIEW_LIMITS } from "../../lib/ai/final-review.mjs";

const wordsFor = (tokens, options = {}) => tokens.map((text, index) => {
  const clip = index >= (options.clipBoundary ?? Infinity) ? 1 : 0;
  const position = clip ? index - options.clipBoundary : index;
  return { id: "original:" + index, clip, start: position * .3, end: position * .3 + .2, text,
    ...(options.speakerBoundary != null ? {speaker: index >= options.speakerBoundary ? 1 : 0} : {}) };
});
const cut = (first, last, replacementFirst, replacementLast) => ({
  firstWord: "original:" + first, lastWord: "original:" + last,
  replacementFirstWord: "original:" + replacementFirst, replacementLastWord: "original:" + replacementLast,
  kind: "falseStart", confidence: .98, reason: "Abandoned delivery replaced by its complete correction",
});
async function run(words, final = {cuts: []}) {
  const calls = [], stages = [];
  const snapshot = structuredClone(words);
  const plan = await runSelection(words, async (...args) => {
    calls.push(args);
    if (calls.length <= 2) return {keeps: [{firstWord: words[0].id, lastWord: words.at(-1).id}]};
    return final;
  }, stage => stages.push(stage));
  assert.deepEqual(words, snapshot, "source text, IDs, timing and order stay unchanged");
  return {plan, calls, stages};
}
test("clean sources, meaningful complete repetition, dialogue, lists and distinct Chinese tokens use only the existing two passes", async () => {
  const cases = [
    wordsFor(["A", "clear", "complete", "thought."]),
    wordsFor(["I", "love", "it!", "I", "love", "it!"]),
    wordsFor(["Please", "check,", "check,", "before", "leaving."]),
    wordsFor(["We", "should", "we", "should", "leave."], {speakerBoundary: 2}),
    wordsFor(["First", "check", "the", "files.", "Then", "check", "the", "forms."]),
    wordsFor(["今天", "一起", "出发", "明天", "继续", "学习"]),
  ];
  for (const words of cases) {
    const {plan, calls, stages} = await run(words);
    assert.equal(calls.length, 2);
    assert.equal(plan.cuts.length, 0);
    assert.ok(!stages.includes("restart_adjudication"));
  }
  assert.equal(deliveryWarnings({cuts: []}, cases.at(-1)).length, 0);
});
test("one bounded local pass removes a retained explicit correction while preserving its unique shared setup", async () => {
  const words = wordsFor(["The", "meeting", "is", "Monday.", "Sorry,", "I", "mean", "Tuesday."]);
  const {plan, calls, stages} = await run(words, {cuts: [cut(3, 6, 7, 7)]});
  assert.equal(calls.length, 3);
  assert.deepEqual(selectedWords(plan, words).map(word => word.text), ["The", "meeting", "is", "Tuesday."]);
  assert.equal(calls[2][3], 1800);
  assert.equal(calls[2][4], 20000);
  assert.equal(stages.filter(stage => stage === "restart_adjudication").length, 1);
  assert.ok(!("words" in calls[2][1]), "no additional whole-recording payload");
});
test("two-word and filler-separated incomplete launches are evidence for one model review, never deterministic cuts", async () => {
  for (const [text, end, replacement] of [
    [["We", "should", "we", "should", "leave."], 1, 2],
    [["We", "need", "to", "check", "uh", "we", "need", "to", "check", "the", "files."], 4, 5],
  ]) {
    const words = wordsFor(text);
    const unchanged = await run(words);
    assert.equal(unchanged.calls.length, 3);
    assert.equal(unchanged.plan.cuts.length, 0, "uncertain local model response keeps original selection");
    const accepted = await run(words, {cuts: [cut(0, end, replacement, words.length - 1)]});
    assert.equal(accepted.calls.length, 3);
    assert.equal(selectedWords(accepted.plan, words)[0].id, "original:" + replacement);
  }
});
test("cross-clip replacement evidence stays visible while each removal and replacement remains source-scoped", async () => {
  const words = wordsFor(["I", "want", "to", "I", "want", "to", "leave."], {clipBoundary: 3});
  const {plan, calls} = await run(words, {cuts: [cut(0, 2, 3, 6)]});
  assert.equal(calls.length, 3);
  assert.deepEqual(new Set(calls[2][1].contexts[0].words.map(word => word.clip)), new Set([0, 1]));
  assert.equal(plan.cuts.length, 1);
  const invalid = await run(words, {cuts: [cut(0, 3, 4, 6)]});
  assert.equal(invalid.plan.cuts.length, 0, "a cross-source removal fails atomically");
});
test("long failed and replacement phrases receive complete context rather than the old fixed 10/20-word window", async () => {
  const first = Array.from({length: 31}, (_, i) => "attempt" + i).concat("unfinished-");
  const next = Array.from({length: 34}, (_, i) => "replacement" + i).concat("complete.");
  const words = wordsFor([...first, ...next]);
  const {plan, calls} = await run(words, {cuts: [cut(0, first.length - 1, first.length, words.length - 1)]});
  assert.equal(calls.length, 3);
  assert.equal(plan.cuts.length, 1);
  const ids = calls[2][1].contexts.flatMap(context => context.words.map(word => word.id));
  assert.ok(ids.includes(words[0].id));
  assert.ok(ids.includes(words.at(-1).id));
  assert.equal(new Set(ids).size, ids.length, "overlapping risks are merged instead of repeating context");
});
test("many risks are merged and limited to eight contexts and 200 serialized original words", async () => {
  const tokens = [];
  for (let scene = 0; scene < 20; scene++) {
    tokens.push(...Array.from({length: 12}, (_, i) => `scene${scene}word${i}`), "wrong.", "Sorry,", "I", "mean",
      ...Array.from({length: 12}, (_, i) => `fixed${scene}word${i}`), "correct.");
  }
  const words = wordsFor(tokens);
  const review = finalReviewInput({cuts: []}, words);
  assert.ok(review.input.contexts.length > 0);
  assert.ok(review.input.contexts.length <= FINAL_REVIEW_LIMITS.contexts);
  const payloadWords = review.input.contexts.flatMap(context => context.words);
  assert.ok(payloadWords.length <= FINAL_REVIEW_LIMITS.words);
  assert.equal(new Set(payloadWords.map(word => word.id)).size, payloadWords.length);
  assert.deepEqual(review.input.retainedWordIds, payloadWords.map(word => word.id));
  const {calls} = await run(words);
  assert.equal(calls.length, 3, "many risks still use one final request");
});
test("out-of-context edits, previously removed evidence and isolated emphasis proposals preserve the valid plan atomically", async () => {
  const words = wordsFor(["We", "should", "uh", "we", "should", "leave.", "Keep", "this", "unique", "fact."]);
  const plan = selectionPlan({keeps: [{firstWord: words[0].id, lastWord: words[1].id}, {firstWord: words[3].id, lastWord: words.at(-1).id}]}, words);
  const review = finalReviewInput(plan, words);
  assert.ok(review.input.contexts.length);
  assert.throws(() => applyFinalReview(plan, words, {cuts: [cut(0, 2, 3, 5)]}, review), /retained/);
  assert.throws(() => applyFinalReview(plan, words, {cuts: [cut(0, 0, 3, 5)]}, review), /repeated-word/);
  const noChange = await finalReview(plan, words, async () => ({cuts: [cut(0, 2, 3, 5)]}));
  assert.equal(noChange, plan);
  const scopeWords = wordsFor(["We", "should", "we", "should", "leave.", "Unique", "later", "fact."]);
  const scopePlan = {cuts: []};
  assert.equal(await finalReview(scopePlan, scopeWords, async () => ({cuts: [cut(5, 7, 2, 4)]})), scopePlan);
});
test("a caption-free or long acoustic gap is not transcript evidence for deleting speech", async () => {
  const words = wordsFor(["Keep", "this", "quiet", "thought."]);
  words[2].start += 20; words[2].end += 20; words[3].start += 20; words[3].end += 20;
  const {calls, plan} = await run(words);
  assert.equal(calls.length, 2);
  assert.equal(plan.cuts.length, 0);
});

// Exact genuine-v4 miss: the optional model found the restart but supplied
// text ('We'/'should') as IDs. Keep rejection atomic; prevent it at generation.
test("a correction already removed leaves the exact short restart in scope with constrained opaque IDs", async () => {
  const words = wordsFor('Here is the plan for our next community event. We should we should meet on Monday. Sorry I mean Tuesday. Bring a notebook and a bottle of water. We will start with introductions and then walk through the project together. Thanks for joining us.'.split(' '));
  const prior = selectionPlan({keeps: [{firstWord: words[0].id, lastWord: words[14].id}, {firstWord: words[19].id, lastWord: words.at(-1).id}]}, words);
  const review = finalReviewInput(prior, words);
  assert.ok(review.input.contexts.some(context => context.risks.includes("repeated_incomplete_launch") && context.words.some(word => word.id === words[9].id)));
  const wrong = {cuts: [{...cut(9, 10, 11, 19), firstWord: "We", lastWord: "should", replacementFirstWord: "We", replacementLastWord: "should"}]};
  assert.equal(await finalReview(prior, words, async () => wrong), prior, "text is never heuristically mapped to an ID");
  let supplied;
  const unchanged = await finalReview(prior, words, async (_instructions, _input, schema) => { supplied = schema; return {cuts: []}; });
  assert.equal(unchanged.cuts.length, prior.cuts.length);
  assert.deepEqual(supplied, finalReviewSchema(review));
  assert.ok(!supplied.$defs.sourceWordId.enum.includes("We"));
  assert.ok(!supplied.$defs.sourceWordId.enum.includes(words[15].id), "already removed correction cannot be replacement evidence");
  assert.deepEqual(supplied.properties.cuts.items.properties.kind.enum, ["retake", "falseStart"]);
  for (const field of ["firstWord", "lastWord", "replacementFirstWord", "replacementLastWord"])
    assert.equal(supplied.properties.cuts.items.properties[field].$ref, "#/$defs/sourceWordId");
  // The retained replacement can end at 'on': it must not cross the earlier cut.
  const accepted = await finalReview(prior, words, async () => ({cuts: [cut(9, 10, 11, 14)]}));
  assert.deepEqual(selectedWords(accepted, words).slice(9, 14).map(word => word.text), ["we", "should", "meet", "on", "Tuesday."]);
});

test("exact genuine-v5 overcut cannot replace a longer launch with its bare shorter prefix", async () => {
  const words = wordsFor('Here is the plan for our next community event. We should we should meet on Monday. Sorry I mean Tuesday. Bring a notebook and a bottle of water. We will start with introductions and then walk through the project together. Thanks for joining us.'.split(' '));
  const prior = selectionPlan({keeps: [{firstWord: words[0].id, lastWord: words[14].id}, {firstWord: words[19].id, lastWord: words.at(-1).id}]}, words);
  const review = finalReviewInput(prior, words);
  const bad = {cuts: [cut(11, 14, 9, 10)]};
  assert.throws(() => applyFinalReview(prior, words, bad, review), /completion/);
  assert.equal(await finalReview(prior, words, async () => bad), prior, "the full preceding validated plan survives atomically");
  const proper = {cuts: [cut(9, 10, 11, 14)]};
  assert.equal(applyFinalReview(prior, words, proper, review).cuts.length, prior.cuts.length + 1);
});
