import type { Document, TextLayer, Word } from "./model.ts";

export const DEFAULT_WORD_HIGHLIGHT = "#ffe066";

const segmentedWords = new Intl.Segmenter(undefined, { granularity: "word" });

export function textWords(text: string) {
  return [...text.matchAll(/\S+/gu)].flatMap(({ 0: value, index }) => {
    if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(value))
      return [{ value, index }];
    return Array.from(segmentedWords.segment(value)).reduce<{ value: string; index: number }[]>((words, part) => {
      if (!part.isWordLike && words.length) words[words.length - 1].value += part.segment;
      else words.push({ value: part.segment, index: index + part.index });
      return words;
    }, []);
  });
}

const comparable = (value: string) =>
  value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "");

const cachedStarts = new WeakMap<Document, WeakMap<TextLayer, number[]>>();

export function textWordStarts(d: Document, layer: TextLayer, duration: number): number[] {
  let cache = cachedStarts.get(d);
  if (!cache) cachedStarts.set(d, cache = new WeakMap());
  const cached = cache.get(layer);
  if (cached) return cached;
  const displayed = textWords(layer.text);
  let starts = displayed.map((_, index) => index * duration / displayed.length);
  const anchor = layer.anchor;
  const audio = anchor?.audioSourceId && d.audio.find(({ id }) => id === anchor.segmentId);
  const segment = audio ? {
    sourceIndex: audio.sourceIndex,
    start: audio.sourceStart,
    end: audio.sourceStart + (audio.end - audio.start) * (audio.speed ?? 1),
    speed: audio.speed ?? 1,
  } : anchor && d.segments.find(({ id }) => id === anchor.segmentId);
  if (anchor && segment) {
    const onset = (word: Word) => {
      const bounds = d.wordAudioBounds?.[word.id];
      return bounds?.leadingSpeech ? Math.max(word.start, bounds.start) : word.start;
    };
    const ids = layer.wordIds && new Set(layer.wordIds);
    const sourceStart = Math.max(anchor.start, segment.start);
    const sourceEnd = Math.min(anchor.end, segment.end);
    const words = d.words.filter((word) => {
      const start = onset(word);
      return word.clip === segment.sourceIndex &&
        (ids ? ids.has(word.id) : start >= anchor.start - 0.003 && word.end > sourceStart && start < sourceEnd);
    }).sort((a, b) => onset(a) - onset(b));
    const spoken = words.flatMap((word) => textWords(word.text).map(({ value }) => ({
      value, start: Math.max(0, Math.min(duration, (onset(word) - sourceStart) / segment.speed)),
    })));
    const spokenWords = spoken.map(({ value, start }) => ({ value: comparable(value), start }))
      .filter(({ value }) => value);
    const displayedWords = displayed.map(({ value }) => comparable(value));
    const matching = displayedWords.filter(Boolean);
    if (spokenWords.length && spokenWords.length === matching.length &&
        spokenWords.every(({ value }, index) => value === matching[index])) {
      let cursor = 0;
      starts = displayedWords.map((value) => value ? spokenWords[cursor++].start
        : spokenWords[Math.max(0, cursor - 1)].start);
    }
  }
  cache.set(layer, starts);
  return starts;
}

export function textWordAt(starts: number[], time: number, duration: number, popDuration = 0.16) {
  let index = -1;
  while (index + 1 < starts.length && time >= starts[index + 1]) index++;
  if (index < 0) return { index, scale: 1 };
  const window = Math.min(0.18, popDuration, ((starts[index + 1] ?? duration) - starts[index]) * 0.7);
  const progress = window > 0 ? Math.min(1, (time - starts[index]) / window) : 1;
  return { index, scale: 1 - 0.15 * (1 - progress) ** 2 + 0.12 * Math.sin(progress * Math.PI) * (1 - progress) };
}
