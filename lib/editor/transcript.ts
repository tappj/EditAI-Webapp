export const NO_AUDIO = "No audio detected.";
export function isSpeechRecoveryOffset(seconds: number) {
  return Number.isInteger(seconds) && seconds >= 0 && seconds % 5 === 0;
}
const TOLERANCE = 0.1;
type TimedText = { start: number; end: number; text: string };
type Token = TimedText & { index: number };
export class TranscriptTimingError extends Error {
  constructor() {
    super(
      "The speech service did not return usable timing. Your original clip is saved; retry to resume its transcription.",
    );
  }
}

/** A single short word spanning several seconds can conceal omitted speech. */
export function requireEditorialWordTiming(words: TimedText[]) {
  for (const { text, start, end } of words) {
    const letters = text.trim().match(/^[\p{P}]*([\p{L}\p{N}]{1,8})[\p{P}]*$/u);
    if (letters && end - start > 2.5) throw new TranscriptTimingError();
  }
}
function seconds(value: unknown) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?s?$/.test(value.trim()))
    return Number(value.trim().replace(/s$/, ""));
  return NaN;
}
function tokens(
  raw: unknown,
  duration: number,
  field: "word" | "text",
): Token[] {
  if (!Array.isArray(raw) || raw.length > 50000)
    throw new TranscriptTimingError();
  return raw.flatMap((item, index) => {
    const value = field === "word" ? (item?.word ?? item?.text) : item?.text;
    if (typeof value !== "string" || value.length > 500)
      throw new TranscriptTimingError();
    const text = value.trim();
    if (!text) return [];
    const start = seconds(item.start),
      end = seconds(item.end);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < -TOLERANCE ||
      end < start ||
      end > duration + TOLERANCE + 1e-6
    )
      throw new TranscriptTimingError();
    return [
      {
        index,
        text,
        start: Math.max(0, Math.min(duration, start)),
        end: Math.max(0, Math.min(duration, end)),
      },
    ];
  });
}
function join(parts: string[]) {
  return parts.reduce(
    (a, b) =>
      !a ? b : /^[,.;:!?\)\]\}，。！？]/u.test(b) ? a + b : a + " " + b,
    "",
  );
}
function normalizeWords(raw: unknown, duration: number): TimedText[] {
  const input = tokens(raw, duration, "word");
  const previous: number[] = [],
    next: number[] = [];
  let anchor = -1;
  input.forEach((t, i) => {
    previous[i] = anchor;
    if (t.end > t.start) anchor = i;
  });
  anchor = -1;
  for (let i = input.length - 1; i >= 0; i--) {
    next[i] = anchor;
    if (input[i].end > input[i].start) anchor = i;
  }
  const groups = new Map<number, Token[]>();
  const distance = (t: Token, i: number) =>
    i < 0
      ? Infinity
      : Math.max(input[i].start - t.start, t.start - input[i].end, 0);
  input.forEach((t, i) => {
    let index = i;
    if (t.end === t.start) {
      const left = previous[i],
        right = next[i],
        a = distance(t, left),
        b = distance(t, right);
      // Preserve zero-duration words/punctuation on an adjacent measured speech
      // interval. Do not fabricate durations or silently drop recognized text.
      index =
        a < b || (a === b && /^[,.;:!?\)\]\}，。！？]/u.test(t.text))
          ? left
          : right;
      if (index < 0 || Math.min(a, b) > TOLERANCE + 1e-6)
        throw new TranscriptTimingError();
    }
    const group = groups.get(index) || [];
    group.push(t);
    groups.set(index, group);
  });
  const output: TimedText[] = [];
  for (const [, members] of [...groups].sort(([a], [b]) => a - b)) {
    const current = {
      start: Math.min(...members.map((x) => x.start)),
      end: Math.max(...members.map((x) => x.end)),
      text: join(members.map((x) => x.text)),
    };
    if (current.end <= current.start || current.text.length > 500)
      throw new TranscriptTimingError();
    const prior = output.at(-1);
    if (prior && current.start < prior.start) {
      // Small overlapping provider jitter is bundled conservatively. Editorial
      // cuts protect the entire measured union and original token order.
      if (
        prior.start - current.start > TOLERANCE + 1e-6 ||
        current.end < prior.start
      )
        throw new TranscriptTimingError();
      prior.start = current.start;
      prior.end = Math.max(prior.end, current.end);
      prior.text = join([prior.text, current.text]);
      if (
        prior.text.length > 500 ||
        (output.length > 1 && prior.start < output.at(-2)!.start)
      )
        throw new TranscriptTimingError();
    } else output.push(current);
  }
  return output;
}
export function normalizeTranscript(
  reply: { words?: unknown; segments?: unknown; text?: unknown },
  duration: number,
): TimedText[] {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 900)
    throw new TranscriptTimingError();
  try {
    const words = normalizeWords(reply.words ?? [], duration);
    if (words.length) return words;
  } catch (error) {
    if (!Array.isArray(reply.segments) || !reply.segments.length) throw error;
  }
  if (Array.isArray(reply.segments) && reply.segments.length) {
    const result = tokens(reply.segments, duration, "text");
    if (
      result.some(
        (t, i) => t.end <= t.start || (i > 0 && t.start < result[i - 1].start),
      )
    )
      throw new TranscriptTimingError();
    return result.map(({ start, end, text }) => ({ start, end, text }));
  }
  if (typeof reply.text === "string" && reply.text.trim())
    throw new TranscriptTimingError();
  return [];
}
// Inspect the canonical mono 16-bit WAV we encode, not an arbitrary user codec.
// Only exact digital silence is rejected; quiet speech is preserved.
export async function hasAudioSignal(audio: Blob) {
  const buffer = await audio.arrayBuffer(),
    v = new DataView(buffer);
  const tag = (i: number) =>
    String.fromCharCode(...new Uint8Array(buffer, i, 4));
  if (buffer.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE")
    return true;
  let pcm = false;
  for (let p = 12; p + 8 <= buffer.byteLength;) {
    const n = v.getUint32(p + 4, true);
    if (p + 8 + n > buffer.byteLength) return true;
    if (tag(p) === "fmt " && n >= 16)
      pcm = v.getUint16(p + 8, true) === 1 && v.getUint16(p + 22, true) === 16;
    if (tag(p) === "data" && pcm) {
      for (let q = p + 8; q + 1 < p + 8 + n; q += 2)
        if (v.getInt16(q, true) !== 0) return true;
      return false;
    }
    p += 8 + n + (n % 2);
  }
  return true;
}

type SpeechRange = { start: number; end: number };
type RecoveryWindow = SpeechRange & { gap: SpeechRange; stretched?: TimedText };

export function isFocusedSpeechOffset(seconds: number) {
  return Number.isFinite(seconds) && seconds >= 0 &&
    Math.abs(seconds * 1000 - Math.round(seconds * 1000)) < 0.001;
}

// Ask for one voiced island at a time. Including later clean takes in the
// same audio request can cause the recognizer to omit the earlier launch again.
export function speechRecoveryWindows(
  duration: number,
  words: readonly TimedText[],
  regions: readonly SpeechRange[],
) {
  if (!words.length) return [];
  const ordered = [...words].sort((a, b) => a.start - b.start);
  const windows: RecoveryWindow[] = [];
  const rounded = (n: number) => Math.round(n * 1000) / 1000;
  const add = (start: number, end: number, at: number, stretched?: TimedText) => {
    if (!stretched && end - start < 0.42) return;
    const before = regions[at - 1]?.end ?? 0;
    const after = regions[at + 1]?.start ?? duration;
    const from = rounded(Math.max(before, start - 0.32));
    const to = Math.min(duration, rounded(Math.min(after, end + (stretched ? 1.1 : 0.3))));
    if (to - from < 0.3 || to - from > 8) return;
    windows.push({ start: from, end: to, gap: { start, end }, stretched });
  };
  let cursor = 0;
  for (const [at, region] of regions.entries()) {
    while (cursor < ordered.length && ordered[cursor].end + 0.04 <= region.start)
      cursor++;
    let start = region.start;
    for (let i = cursor; i < ordered.length && ordered[i].start < region.end; i++) {
      const word = ordered[i];
      add(start, Math.min(region.end, word.start - 0.04), at);
      const before = regions[at - 1];
      if (before && word.end - word.start > 0.9 &&
          /^[\p{L}]{2,7}$/u.test(word.text.trim()) &&
          word.text.toLowerCase() !== ordered[i + 1]?.text.toLowerCase() &&
          word.start < before.end - 0.12 && word.end > region.start + 0.12 &&
          region.start - before.end >= 0.24)
        add(region.start, Math.min(region.end, word.end + 0.15), at, word);
      start = Math.max(start, word.end + 0.04);
    }
    add(start, region.end, at);
  }
  const weight = (w: RecoveryWindow) => (w.stretched ? 1.4 : 0) + w.gap.end - w.gap.start;
  return windows.sort((a, b) => weight(b) - weight(a))
    .slice(0, 7)
    .sort((a, b) => a.start - b.start);
}

export function recoveredSpeechWords(
  candidates: readonly TimedText[],
  existing: readonly TimedText[],
  gap: SpeechRange,
) {
  return candidates.filter((word) => {
    const center = (word.start + word.end) / 2;
    return center >= gap.start - 0.27 && center <= gap.end + 0.24 &&
      !existing.some((prior) => {
        const overlap = Math.min(prior.end, word.end) - Math.max(prior.start, word.start);
        return overlap > (word.end - word.start) * 0.3;
      });
  });
}
