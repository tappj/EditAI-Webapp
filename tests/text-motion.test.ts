import test from "node:test";
import assert from "node:assert/strict";
import { captions, newDocument, newSegment, textTiming, type TextLayer } from "../lib/editor/model.ts";
import { textWordAt, textWords, textWordStarts } from "../lib/editor/text-motion.ts";
import { chatSchemaFor } from "../lib/ai/chat.mjs";

test("word effects use measured source onset after playback speed and survive reopening", () => {
  const doc = newDocument();
  doc.sources = [{id:"v",name:"v.mp4",kind:"video",mime:"video/mp4",duration:7,width:320,height:180}];
  doc.segments = [newSegment(0, 7)];
  doc.segments[0].speed = 2;
  doc.words = [
    {id:"one",clip:0,text:"One",start:1,end:1.3},
    {id:"two",clip:0,text:"two",start:1.4,end:1.7},
    {id:"three",clip:0,text:"three.",start:1.8,end:2.2},
  ];
  doc.wordAudioBounds = {two:{start:1.5,end:1.7,leadingSpeech:true}};
  const reopened = JSON.parse(JSON.stringify(captions(doc)));
  const layer = reopened.texts[0];
  assert.deepEqual(layer.wordIds, ["one","two","three"]);
  const timing = textTiming(reopened, layer);
  const duration = timing.end - timing.start;
  const starts = textWordStarts(reopened, layer, duration);
  assert.deepEqual(starts.map((start) => Math.round(start * 1000)), [10,260,410]);
  assert.equal(textWordAt(starts, 0, duration).index, -1);
  assert.equal(textWordAt(starts, 0.22, duration).index, 0);
  assert.equal(textWordAt(starts, 0.27, duration).index, 1);
  assert.equal(textWordAt(starts, 0.42, duration).index, 2);
  assert.equal(textWordAt(starts, duration, duration).scale, 1);
});

test("older captions recover timestamps, and manual titles use complete words across lines", () => {
  const doc = newDocument();
  doc.segments = [newSegment(0, 7)];
  doc.words = [
    {id:"one",clip:0,text:"First,",start:1,end:1.2},
    {id:"two",clip:0,text:"second!",start:1.7,end:2.1},
  ];
  const layer = {text:"FIRST, SECOND!", anchor:{segmentId:doc.segments[0].id,start:0.98,end:2.16}} as TextLayer;
  assert.deepEqual(textWordStarts(doc, layer, 1.18).map((time) => Math.round(time * 1000)), [20,720]);
  const title = {text:"One fine\nmorning!"} as TextLayer;
  assert.deepEqual(textWords(title.text).map(({value}) => value), ["One","fine","morning!"]);
  assert.deepEqual(textWordStarts(doc, title, 3), [0,1,2]);
  assert.equal(textWordAt([0,1,2], 1, 3).scale, 0.85);
  assert.ok(textWordAt([0,1,2], 1.1, 3).scale > 1);
});

test("Eva offers new text options only to clients that support them", () => {
  const effectSchema = (wordTextEffectsV1: boolean) =>
    chatSchemaFor({wordTextEffectsV1}).properties.operations.items.properties.style.properties;
  assert.ok(effectSchema(true).animationIn.enum.includes("wordByWord"));
  assert.ok(effectSchema(true).animationIn.enum.includes("wordHighlight"));
  assert.ok(effectSchema(true).animationOut.enum.includes("shake"));
  assert.ok(!effectSchema(true).animationOut.enum.includes("wordByWord"));
  assert.ok(!effectSchema(false).animationIn.enum.includes("wordHighlight"));
  assert.equal(effectSchema(false).backgroundFit, undefined);
});
