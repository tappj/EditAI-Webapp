import { audioSourceIndex, segmentDuration, type Document, type Segment } from "./model.ts";
import { effectiveFades } from "./motion.ts";

function isContinuous(left: Segment, right: Segment) {
  return left.sourceIndex === right.sourceIndex &&
    left.speed === right.speed &&
    Math.abs(left.end - right.start) < 1e-7;
}

// Decoder runs follow the original media clock. The compositor still applies
// each timeline segment's own appearance, captions, and audio settings.
export function sourceRuns(segments: readonly Segment[]) {
  const runs: { first: number; last: number }[] = [];
  const runAt = segments.map((segment, index) => {
    if (index && isContinuous(segments[index - 1], segment))
      runs[runs.length - 1].last = index;
    else
      runs.push({ first: index, last: index });
    return runs.length - 1;
  });
  return { runs, runAt };
}

export function primaryAudioSpans(doc: Document) {
  const spans: {
    index: number; start: number; end: number; speed: number;
    volume: number; time: number; fadeIn: number; fadeOut: number;
  }[] = [];
  let time = 0;
  doc.segments.forEach((segment, i) => {
    const length = segmentDuration(segment);
    const fades = effectiveFades(segment, length);
    const index = audioSourceIndex(doc, segment);
    const previous = spans.at(-1);
    if (previous && isContinuous(doc.segments[i - 1], segment) &&
        previous.index === index && previous.volume === segment.volume &&
        !previous.fadeOut && !fades.fadeIn) {
      previous.end = segment.end;
      previous.fadeOut = fades.fadeOut;
    } else {
      spans.push({
        index, start: segment.start, end: segment.end, speed: segment.speed,
        volume: segment.volume, time, ...fades,
      });
    }
    time += length;
  });
  return spans;
}
