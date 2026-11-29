import test from "node:test";
import assert from "node:assert/strict";
import { temporalEvidence, audioEvidence } from "../../lib/editor/reference-metrics.ts";
import { newDocument, newSegment, captions, applyOperations } from "../../lib/editor/model.ts";
import { validateChatRequest, validateChatReply, instructionsForChat, chatOperationKinds } from "../../lib/ai/chat.mjs";

function fixture() {
  const d = newDocument();
  d.sources = [
    {
      id: crypto.randomUUID(),
      name: "speech.mp4",
      duration: 10,
      width: 720,
      height: 1280,
      kind: "video",
      mime: "video/mp4",
    },
  ];
  d.segments = [newSegment(0, 10)];
  d.words = [
    { id: "stable:0", clip: 0, start: 2, end: 3, text: "A phrase" },
    { id: "stable:1", clip: 0, start: 5, end: 6, text: "Another phrase" },
  ];
  return captions(d);
}
test("matching fonts supports genuine weight patches and bounded temporal metadata, retaining older clients", () => {
  const d = fixture(),
    request: any = {
      mode: "chat",
      prompt: "Match this reference",
      messages: [],
      document: {
        segments: d.segments.map((s) => ({ ...s, source: s.sourceIndex })),
      },
      sourceDurations: [10],
      supportedOperations: chatOperationKinds,
      reference: {
        kind: "video",
        name: "example.mp4",
        width: 720,
        height: 1280,
        duration: 3,
        safePlacement: true,
        textObservations: [
          {
            time: 1,
            lines: ["Bright story"],
            left: 0.2,
            top: 0.2,
            right: 0.8,
            bottom: 0.3,
            confidence: 95,
            strokeWidth: 0.01,
          },
        ],
        frames: [
          { base64JPEG: "/9j/", timeSeconds: 1, role: "detail" },
          {
            base64JPEG: "/9j/",
            timeSeconds: 2,
            role: "motion",
            times: [1, 1.1, 1.2, 1.3, 1.4, 1.5],
          },
        ],
        temporal: temporalEvidence(
          [
            { time: 0, change: 0 },
            { time: 3, change: 0.5 },
          ],
          3,
        ),
        audio: audioEvidence(new Float32Array(100), 100),
      },
    };
  assert.equal(validateChatRequest(request), request);
  assert.match(instructionsForChat(request), /SIX chronological tiles/);
  assert.match(instructionsForChat(request), /original speed metadata/);
  const reply = {
    message: "Applied",
    generateCaptions: false,
    operations: [
      {
        kind: "captionStyle",
        target: null,
        start: null,
        end: null,
        value: null,
        text: null,
        scope: "captions",
        style: { font: "tiktokClassic", fontWeight: 700 },
        crop: null,
        media: null,
      },
    ],
  };
  validateChatReply(reply, request);
  assert.equal(applyOperations(d, reply.operations).texts[0].fontWeight, 700);
  assert.throws(() =>
    validateChatRequest({
      ...request,
      reference: {
        ...request.reference,
        temporal: {
          ...request.reference.temporal,
          sceneChangeCandidates: [9999],
        },
      },
    }),
  );
  assert.throws(() =>
    validateChatRequest({
      ...request,
      reference: {
        ...request.reference,
        frames: [
          ...request.reference.frames,
          { base64JPEG: "/9j/", role: "motion", times: [3, 2, 1] },
        ],
      },
    }),
  );
  assert.throws(() =>
    validateChatReply(
      {
        ...reply,
        operations: [{ ...reply.operations[0], kind: "speedRange" }],
      },
      { supportedOperations: ["speed"] },
    ),
  );
});
