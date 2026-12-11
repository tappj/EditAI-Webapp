import test from "node:test";
import assert from "node:assert/strict";
import { applyCuts, captions, nonSpeechCuts, newDocument, newSegment, textTiming } from "../lib/editor/model.ts";
import { deleteTimelineSelection, gestureTimelineSelection, gestureEdit, type TimelineSelection } from "../lib/editor/timeline.ts";
import { asksForAutomaticCut, needsCutEvidence, pauseCutScope } from "../lib/editor/chat-cut.ts";

test("Eva recognizes Auto Cut and scopes a dead-space-only request to timeline positions", () => {
  const request = "Can you please cut out the dead space in the first three Clips only";
  assert.deepEqual(pauseCutScope(request, 4), { start: 0, end: 3 });
  assert.deepEqual(pauseCutScope("Trim the pauses in the last two clips.", 4), { start: 2, end: 4 });
  assert.equal(pauseCutScope("Cut out the dead space and add subtitles", 4), undefined);
  assert.ok(needsCutEvidence("Can you tighten the pacing?"));
  assert.equal(needsCutEvidence("Please do not cut the dead space"), false);
  assert.equal(nonSpeechCuts(6, [], [{ start: 1, end: 4 }], 0).length, 0);
  assert.equal(nonSpeechCuts(6, [], [{ start: 1, end: 4 }], 0, true).length, 2);
  assert.equal(nonSpeechCuts(6, [], [], 0, true).length, 0);
  assert.ok(asksForAutomaticCut("Can you please auto-cut this video?"));
  assert.equal(asksForAutomaticCut("Auto Cut the first three clips"), false);
});

test("a scoped cut follows the selected segment ID even when another clip has identical source times", () => {
  const d = newDocument();
  d.sources = [{ id: crypto.randomUUID(), name: "same.mp4", duration: 6, width: 720, height: 1280, mime: "video/mp4", kind: "video" }];
  d.segments = Array.from({ length: 4 }, () => ({ ...newSegment(0, 6), end: 4 }));
  const fourth = structuredClone(d.segments[3]);
  const next = applyCuts(d, d.segments.slice(0, 3).map(({ id }) => ({ clip: 0, start: 0, end: 1, segmentId: id })));
  assert.deepEqual(next.segments.map((clip) => clip.start), [1, 1, 1, 0]);
  assert.deepEqual(next.segments[3], fourth);
});

test("audio and overlays follow footage through early trims, deletion and group moves", () => {
  const d = newDocument();
  d.sources = [{ id: crypto.randomUUID(), name: "same.mp4", duration: 6, width: 720, height: 1280, mime: "video/mp4", kind: "video" }];
  d.segments = Array.from({ length: 4 }, () => newSegment(0, 6));
  d.audio = [{ id: crypto.randomUUID(), lane: 0, sourceIndex: 0, sourceStart: 0, start: 13, end: 16, volume: 1, fadeIn: 0, fadeOut: 0 }];
  d.overlays = [{ id: crypto.randomUUID(), sourceIndex: 0, sourceStart: 0, start: 13.5, end: 16, x: 0.5, y: 0.5, width: 0.5, opacity: 1 }];
  const shrunk = gestureEdit(d, "segments", d.segments[0].id, "end", -2);
  assert.deepEqual([shrunk.audio[0].start, shrunk.audio[0].end, shrunk.overlays[0].start], [11, 14, 11.5]);
  const removed = deleteTimelineSelection(d, [{ track: "segments", id: d.segments[0].id }]);
  assert.deepEqual([removed.audio[0].start, removed.audio[0].end, removed.overlays[0].start], [7, 10, 7.5]);
  const selected: TimelineSelection[] = [
    { track: "segments", id: d.segments[1].id },
    { track: "segments", id: d.segments[2].id },
    { track: "audio", id: d.audio[0].id },
  ];
  const moved = gestureTimelineSelection(d, selected, "move", -10);
  assert.deepEqual(moved.segments.map(({ id }) => id), [d.segments[1].id, d.segments[2].id, d.segments[0].id, d.segments[3].id]);
  assert.equal(moved.audio[0].start, 7);
  assert.equal(moved.overlays[0].start, 7.5);
});

test("captions from a legacy voice recording follow its trimmed and retimed audio clip", () => {
  const d = newDocument();
  const video = { id: crypto.randomUUID(), name: "footage.mp4", duration: 12, width: 720, height: 1280, mime: "video/mp4", kind: "video" as const };
  const voice = { ...video, id: crypto.randomUUID(), name: "Voice recording 2-00.wav", mime: "audio/wav", kind: "audio" as const };
  d.sources = [video, voice, { ...voice, id: crypto.randomUUID(), name: "music.wav" }];
  d.segments = [newSegment(0, 12)];
  d.audio = [1, 2].map((sourceIndex, lane) => ({
    id: crypto.randomUUID(), sourceIndex, lane, sourceStart: 1, speed: 2,
    start: 4, end: 7, volume: 1, fadeIn: 0, fadeOut: 0,
  }));
  d.words = [
    { id: "video", clip: 0, start: 1, end: 1.5, text: "Dialogue." },
    { id: "voice", clip: 1, start: 2, end: 2.5, text: "Voiceover." },
    { id: "music", clip: 2, start: 2, end: 2.5, text: "Lyrics." },
  ];
  const captioned = captions(d);
  assert.deepEqual(captioned.texts.map(({ text }) => text), ["Dialogue.", "Voiceover."]);
  const [speech, narration] = captioned.texts;
  assert.deepEqual(narration.wordIds, ["voice"]);
  assert.equal(textTiming(captioned, narration).start, 4.49);
  const shifted = gestureEdit(captioned, "audio", d.audio[0].id, "move", 1);
  assert.equal(textTiming(shifted, narration).start, 5.49);
  const cut = applyCuts(captioned, [{ clip: 0, start: 0, end: 2 }]);
  assert.equal(textTiming(cut, narration).start, 2.49);
  assert.deepEqual(captions(captioned, "single", true).texts[0], speech);
});
