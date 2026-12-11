import { assembleReference } from "../../lib/editor/reference-sequence.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { referenceTextMode, isReferenceSpeechWord } from "../../lib/editor/reference-intent.ts";
import { temporalEvidence, audioEvidence, referenceShotSamples } from "../../lib/editor/reference-metrics.ts";
import { newDocument, newSegment, captions, applyOperations, applyCaptionStyleCycle, textTiming } from "../../lib/editor/model.ts";
import { validateChatRequest, validateChatReply, instructionsForChat, chatOperationKinds, chatSchemaFor, modelReferenceData } from "../../lib/ai/chat.mjs";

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

test("word-by-word reference styles repeat in final playback order without changing text or source anchors", () => {
  const doc = fixture();
  const second = { ...newSegment(0, 10), start: 4 };
  const first = newSegment(0, 4);
  doc.segments = [second, first];
  doc.words = [
    { id: "stable:0", clip: 0, start: 2, end: 2.4, text: "one" },
    { id: "stable:1", clip: 0, start: 3, end: 3.4, text: "two" },
    { id: "stable:2", clip: 0, start: 5, end: 5.4, text: "three" },
  ];
  const context = { reference: { kind: "video" }, referenceTextMotionV1: true, document: doc };
  const reply = {
    message: "Matched the alternating caption styles.",
    generateCaptions: false,
    captionFormat: "single",
    operations: [],
    captionStyleCycle: [
      { font: "tiktokClassic", fontWeight: 800, textColor: { red: 1, green: 0.97, blue: 0.66 }, animationIn: "none" },
      { font: "dancingScript", textColor: { red: 1, green: 1, blue: 1 }, animationIn: "pop", animationDuration: 0.12 },
    ],
  };
  const parsed = validateChatReply(reply, context);
  assert.match(instructionsForChat(context), /pale-yellow heavy rounded sans/);
  assert.ok(chatSchemaFor(context).properties.operations.items.properties.style.properties.animationIn.enum.includes("slideLeft"));
  assert.throws(() => validateChatReply(reply, { ...context, referenceTextMotionV1: false }));
  assert.throws(() => validateChatReply({ ...reply, captionFormat: "standard" }, context));
  assert.throws(() => validateChatReply({ ...reply, captionStyleCycle: [reply.captionStyleCycle[0]] }, context));
  assert.throws(() => validateChatReply({ ...reply, captionStyleCycle: [reply.captionStyleCycle[0], reply.captionStyleCycle[0]] }, context));
  assert.throws(() => validateChatReply({ ...reply, captionStyleCycle: [{ font: "unavailable" }, reply.captionStyleCycle[1]] }, context));
  assert.throws(() => validateChatReply({ ...reply, captionStyleCycle: [{ animationDuration: 3 }, reply.captionStyleCycle[1]] }, context));

  const before = applyOperations(captions(doc, "single"), [
    { kind: "addText", text: "Original title", start: 0, end: 3, style: { animationIn: "slideLeft" } },
  ]);
  before.texts.reverse();
  const after = applyCaptionStyleCycle(before, parsed.captionStyleCycle);
  const styled = after.texts.filter((t) => t.anchor)
    .sort((a, b) => textTiming(after, a).start - textTiming(after, b).start);
  assert.deepEqual(styled.map((t) => [t.text, t.font, t.color, t.animation]), [
    ["three", "TikTok Sans", "#fff7a8", "none"],
    ["one", "Dancing Script", "#ffffff", "pop"],
    ["two", "TikTok Sans", "#fff7a8", "none"],
  ]);
  assert.deepEqual(after.words, before.words);
  assert.deepEqual(after.segments, before.segments);
  assert.deepEqual(after.texts.map((t) => t.anchor), before.texts.map((t) => t.anchor));
  assert.deepEqual(after.texts[0], before.texts[0]);
});

test("reference model sampling keeps the title entrance and a spread of caption words", () => {
  const details = [0.64, 0.94, 3, 8, 13, 18, 23, 28, 33, 38]
    .map((timeSeconds) => ({ role: "detail", timeSeconds }));
  const motion = (start: number, step: number, repeatTransitions = 0) => ({
    role: "motion",
    times: Array.from({ length: 6 }, (_, index) => start + index * step),
    repeatTransitions,
  });
  const entrance = motion(0, 1 / 12);
  const words = motion(0.46, 0.19);
  const laterMotion = motion(18, 1 / 30, 4);
  const reference = { frames: [...details, entrance, words, motion(4, 1 / 30), laterMotion, motion(36, 1 / 30)] };
  const picked = modelReferenceData({ reference }).reference.frames;
  for (const frame of [details[0], details[1], details.at(-1), entrance, words, laterMotion])
    assert.ok(picked.includes(frame));
});

test("template layers require their own valid reference boxes and clip cues at the target end", () => {
  const doc = applyOperations(fixture(), [
    { kind: "addText", text: "Existing manual text", start: 0, end: 1 },
  ]);
  const context = {
    reference: { kind: "video", duration: 12 },
    referenceBoxesV1: true,
    referenceTextTemplate: true,
    document: doc,
  };
  const add = (text: string, start: number, end: number, top: number) => ({
    kind: "addText",
    text,
    start,
    end,
    style: { italic: true },
    referenceBox: {
      lines: ["Measured ink"],
      left: 0.14,
      right: 0.48,
      top,
      bottom: top + 0.03,
      strokeWidth: 0,
    },
  });
  const ops = [add("[edition]", 1, 3, 0.26), add("8:30am", 9, 11, 0.52), add("[later]", 10, 12, 0.48)];
  const reply = { message: "Added the editable template.", generateCaptions: false, operations: ops };
  assert.match(instructionsForChat(context), /omit later cues outside it/);
  assert.throws(() => validateChatReply(reply, { ...context, referenceBoxesV1: false }));
  for (const patch of [
    { referenceBox: null },
    { referenceBox: { ...ops[0].referenceBox, bottom: 0.1 } },
    { referenceBox: { ...ops[0].referenceBox, lineCenters: [0.4] } },
    { referenceBox: { ...ops[0].referenceBox, lines: ["one", "two"], lineCenters: [0.28, 0.27] } },
    { start: null },
    { end: 0.5 },
    { kind: "retimeText" },
  ]) {
    assert.throws(() => validateChatReply({
      ...reply, operations: [{ ...ops[0], ...patch }],
    }, context));
  }
  const seen: number[] = [];
  const parsed = validateChatReply({
    ...reply,
    operations: [{ kind: "removeText", scope: "captions" }, ...ops],
  }, context);
  const result = applyOperations(doc, parsed.operations, (layer, box) => {
    seen.push(box.top);
    return { ...layer, y: box.top };
  });
  assert.deepEqual(seen, [0.26, 0.52]);
  assert.ok(result.texts.every((t) => t.kind === "text" && !t.anchor));
  assert.deepEqual(result.texts[0], doc.texts.find((t) => t.kind === "text"));
  assert.deepEqual(result.texts.slice(1).map(
    (t) => [t.text, t.start, t.end, t.y, t.italic],
  ), [["[edition]", 1, 3, 0.26, true], ["8:30am", 9, 10, 0.52, true]]);
  assert.deepEqual(result.words, doc.words);
  const measured = validateChatReply({
    ...reply,
    operations: [{
      ...ops[0],
      referenceBox: {
        ...ops[0].referenceBox,
        lines: ["line one", "line two"],
        lineCenters: [0.27, 0.28],
      },
    }],
  }, context);
  assert.deepEqual(measured.operations[0].referenceBox.lineCenters, [0.27, 0.28]);
});

test("implicit silent references select template or restyle while spoken captions keep the speech flow", () => {
  for (const prompt of ["Can you add captions like this?", "Can you edit in this style?", "Use this style reference."]) {
    assert.equal(referenceTextMode(prompt, false, false), "template");
    assert.equal(referenceTextMode(prompt, false, true), "restyle");
    assert.equal(referenceTextMode(prompt, true, true), undefined);
  }
  assert.equal(referenceTextMode("Match the style of my existing text", true, true), "restyle");
  assert.equal(referenceTextMode("Add a template", true, true), "template");
  assert.equal(referenceTextMode("Warm up the shadows", false, false), undefined);
  assert.equal(referenceTextMode("Edit in this style, but no captions", false, false), undefined);
  assert.equal(referenceTextMode("Edit in this style, but only match pacing", false, false), undefined);
  assert.equal(isReferenceSpeechWord("[Music playing]"), false);
  assert.equal(isReferenceSpeechWord("(background music)"), false);
  assert.equal(isReferenceSpeechWord("♫"), false);
  assert.equal(isReferenceSpeechWord("This music is too loud"), true);
});

test("reference text mode rejects speech requests and calibrates existing manual layers without replacing them", () => {
  const document = fixture();
  const title = {id:"editor-title",kind:"text",text:"My own title",start:1,end:4,
    x:0.5,y:0.3,size:0.06,font:"Inter",color:"#ffffff",background:"transparent",outline:false,animation:"none"};
  document.texts.push(title as any);
  const box = {left:0.2,top:0.2,right:0.8,bottom:0.4,strokeWidth:0,lines:["A reference heading"]};
  const base = {referenceBoxesV1:true,referenceTextMotionV1:true,reference:{textObservations:[{...box,confidence:0.9}]},
    supportedOperations:chatOperationKinds,document};
  const make = (operations: any[]) => ({message:"Matched your text.",generateCaptions:false,operations});
  const restyle = {...base,referenceTextMode:"restyle"};
  const matched = validateChatReply(make([{kind:"captionStyle",target:title.id,referenceBox:box,style:{italic:true}}]),restyle);
  const styled = applyOperations(document,matched.operations,(layer, measurement) => ({...layer,x:measurement.left}));
  const result = styled.texts.find(({id}) => id === title.id)!;
  assert.equal(result.text,title.text);
  assert.equal(result.start,title.start);
  assert.equal(result.x,box.left);
  assert.equal(result.italic,true);
  assert.throws(() => validateChatReply(make([{kind:"updateText",target:title.id,text:"New words"}]),restyle), /preserve their wording/);
  const template = {...base,referenceTextMode:"template",referenceTextTemplate:true};
  assert.throws(() => validateChatReply({...make([]),generateCaptions:true},template), /omit speech generation/);
  assert.throws(() => validateChatReply(make([]),template), /create editable placeholder layers/);
  assert.ok(validateChatReply(make([{kind:"addText",text:"[Your heading]",start:0,end:2,referenceBox:box}]),template));
});

test("mixed reference sampling retains the speech gap and its cutaway sequence", () => {
  const details = [0.75, 0.95, 3, 9, 15, 21, 27, 33, 39, 45]
    .map((timeSeconds) => ({ role: "detail", timeSeconds }));
  const opening = { role: "motion", times: [0, 0.08, 0.16, 0.24, 0.32, 0.4] };
  const cutaway = { role: "motion", times: [18, 19, 20, 21, 22, 23] };
  const reference = {
    audio: { speechWindows: [{ start: 0, end: 17 }, { start: 25, end: 48 }] },
    frames: [...details, opening, cutaway],
  };
  const picked = modelReferenceData({ reference }).reference.frames;
  for (const frame of [details[2], details[5], details.at(-1), opening, cutaway])
    assert.ok(picked.includes(frame));
});

test("reference clarification offers choices before making timeline changes", () => {
  const context = { reference: { kind: "video" } };
  const reply = {
    message: "Which edit should I match?\nA) Caption styling\nB) Cut pacing\nC) Both",
    operations: [],
    generateCaptions: false,
  };
  assert.equal(validateChatReply(reply, context).message, reply.message);
  assert.throws(() => validateChatReply({ ...reply, message: "Which edit should I match?" }, context), /2–3 choices/);
  assert.throws(() => validateChatReply({ ...reply, generateCaptions: true }, context), /wait for the clarification/);
});

test("reference shot matching accepts bounded source stills and can insert muted primary B-roll", () => {
  const doc = fixture();
  const request = {
    mode: "chat",
    prompt: "Match the screen cutaway and keep it silent.",
    messages: [],
    document: { segments: doc.segments.map((s) => ({ ...s, source: s.sourceIndex })) },
    sources: [{ name: "speech.mp4", isAudioOnly: false }],
    sourceDurations: [10],
    mutedPrimaryClipV1: true,
    reference: {
      kind: "video",
      name: "reference.mp4",
      duration: 3,
      frames: [
        { base64JPEG: "/9j/", timeSeconds: 0 },
        { base64JPEG: "/9j/", timeSeconds: 2 },
      ],
    },
    sourcePreviews: [{
      base64JPEG: "/9j/",
      frames: [{ source: 0, timeSeconds: 2 }],
    }],
  };
  assert.equal(validateChatRequest(request), request);
  assert.match(instructionsForChat(request), /Set media.isMuted:true on addClip/);
  assert.match(instructionsForChat(request), /compute cumulative output time after all edits/);
  for (const frame of [{ source: -1, timeSeconds: 2 }, { source: 0, timeSeconds: 10 }]) {
    assert.throws(() => validateChatRequest({
      ...request, sourcePreviews: [{ ...request.sourcePreviews[0], frames: [frame] }],
    }), /Invalid source previews/);
  }
  const edited = applyOperations(doc, [{
    kind: "addClip", start: 2, end: 4, value: 1, media: { source: 0, isMuted: true },
  }]);
  assert.equal(edited.segments[0].volume, 1);
  assert.equal(edited.segments[1].volume, 0);
  assert.equal(edited.segments[1].end - edited.segments[1].start, 2);
});

test("one-pass reference cuts keep source identities, mute cutaways, and preserve separate voiceover cues", () => {
  const doc = fixture();
  doc.texts = [];
  const request = {
    mode: "chat",
    prompt: "Cut these like the example and fill the gaps for voiceover.",
    messages: [],
    document: { ...doc, segments: doc.segments.map((clip) => ({ ...clip, source: clip.sourceIndex })) },
    sources: [{ name: "speech.mp4", isAudioOnly: false }],
    sourceDurations: [10],
    referenceSequenceV1: true,
    supportedOperations: chatOperationKinds,
    reference: {
      kind: "video", name: "reference.mp4", duration: 3,
      frames: [{ base64JPEG: "/9j/", timeSeconds: 0 }, { base64JPEG: "/9j/", timeSeconds: 2 }],
    },
  };
  const transcript = [{ start: 0.1, end: 0.8, text: "Introduction" }];
  assert.doesNotThrow(() => validateChatRequest({ ...request, referenceTranscript: transcript }));
  assert.throws(() => validateChatRequest({
    ...request, referenceTranscript: [{ ...transcript[0], end: 4 }],
  }), /Invalid reference transcript/);
  assert.equal(referenceTextMode(request.prompt, true, false, true), undefined);
  assert.equal(referenceTextMode("Edit these silent clips and add captions for the voiceover", false, false, true), undefined);
  assert.equal(referenceTextMode("Edit my clips in this style", false, false, true), undefined);
  assert.equal(referenceTextMode("Add captions in this style", false, false, true), "template");
  const row = { source: 0, start: 1.8, end: 3.3, speed: 1, muted: false, zoom: 1.15 };
  const sequence = [row, { source: 0, start: 4.8, end: 6.3, speed: 1, muted: true, zoom: null }];
  const reply = validateChatReply({
    message: "Applied the cut",
    generateCaptions: true,
    captionFormat: "boxed",
    referenceSequence: sequence,
    operations: [{ kind: "addText", text: "[Record this line]", start: 1.5, end: 3 }],
  }, request);
  const assembled = assembleReference(doc, reply.referenceSequence);
  const edited = applyOperations(captions(assembled, "boxed"), reply.operations);
  assert.deepEqual(edited.words.map((word) => word.id), doc.words.map((word) => word.id));
  assert.deepEqual(edited.segments.map((clip) => clip.volume), [1, 0]);
  assert.equal(edited.segments[0].appearance.cameraZoom?.scale, 1.15);
  assert.deepEqual(edited.texts.map((layer) => layer.text), ["A phrase", "[Record this line]"]);
  assert.throws(() => validateChatReply({ ...reply, referenceSequence: [{ ...row, end: 11 }] }, request), /referenceSequence/);
  assert.throws(() => validateChatReply({
    ...reply, operations: [{ kind: "delete", target: doc.segments[0].id }],
  }, request), /referenceSequence/);
  assert.throws(() => assembleReference(captions(doc), sequence), /invalid footage sequence/);
});

test("reference overview uses mid-shot samples across short and long takes", () => {
  const samples = Array.from({ length: 201 }, (_, i) => ({
    time: i / 5, change: [25, 31, 36, 125, 143, 154].includes(i) ? 0.23 : 0.025,
  }));
  assert.deepEqual(referenceShotSamples(samples, 40).map((time) => Number(time.toFixed(2))), [2.5, 5.6, 6.7, 16.1, 26.8, 29.7, 35.4]);
});
