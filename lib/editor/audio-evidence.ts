import { wordAudioBounds, type AudioWordBound } from "./word-audio-bounds.ts";
import { speechRegions } from "./speech-regions";
import {
  nonSpeechCuts,
  silenceCuts,
  isNonSpeechMarker,
  type Word,
} from "./model";
import { finalQuietCuts, type AudioRange } from "./audio-final-check.ts";
import { detectedThroatClears } from "./throat-clears";
export const QUIET_CUT_VERSION = 11;
const evidenceCache = new WeakMap<Blob, ReturnType<typeof measureAudioEvidence>>();

// Reuse decoded samples and VAD when checking the same WAV after text recovery.
export function prepareAudioEvidence(audio: Blob) {
  let pending = evidenceCache.get(audio);
  if (!pending) {
    pending = measureAudioEvidence(audio);
    evidenceCache.set(audio, pending);
    void pending.then((result) => {
      if (!result?.regions) evidenceCache.delete(audio);
    }, () => evidenceCache.delete(audio));
  }
  return pending;
}

// Read our own FFmpeg output (mono, 16-bit PCM WAV), never a guessed source encoding.
async function measureAudioEvidence(audio: Blob) {
  const buffer = await audio.arrayBuffer(),
    view = new DataView(buffer);
  const tag = (i: number) =>
    String.fromCharCode(...new Uint8Array(buffer, i, 4));
  if (buffer.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    return null;
  }
  let rate = 0,
    bits = 0,
    channels = 0,
    data = 0,
    size = 0;
  for (let i = 12; i + 8 <= buffer.byteLength;) {
    const n = view.getUint32(i + 4, true),
      type = tag(i);
    if (type === "fmt " && n >= 16) {
      channels = view.getUint16(i + 10, true);
      rate = view.getUint32(i + 12, true);
      bits = view.getUint16(i + 22, true);
    }
    if (type === "data") {
      data = i + 8;
      size = Math.min(n, buffer.byteLength - data);
      break;
    }
    i += 8 + n + (n % 2);
  }
  if (!data || channels !== 1 || bits !== 16 || !rate) {
    return null;
  }
  const samples = new Float32Array(Math.floor(size / 2));
  for (let i = 0; i < samples.length; i++)
    samples[i] = view.getInt16(data + i * 2, true) / 32768;
  return { samples, rate, regions: await speechRegions(samples, rate) };
}
export async function quietPauses(
  audio: Blob,
  words: Word[],
  clip: number,
  offset = 0,
  onSpeechAnalyzed?: (
    complete: boolean,
    bounds?: Record<string, AudioWordBound>,
    regions?: AudioRange[],
  ) => void,
  allowSpeechDetectionAlone = false,
) {
  const measured = await prepareAudioEvidence(audio);
  if (!measured) {
    onSpeechAnalyzed?.(false);
    return [];
  }
  const { samples, rate, regions } = measured;
  const local = words
    .filter((w) => w.clip === clip && w.end > offset)
    .map((w) => ({
      ...w,
      start: Math.max(0, w.start - offset),
      end: w.end - offset,
    }));
  const bounds = regions ? wordAudioBounds(samples, rate, local, offset) : undefined;
  const first = local[0], onset = regions?.[0]?.start;
  if (offset === 0 && bounds && first && !bounds[first.id] && onset != null &&
      first.start <= 0.08 && onset - first.start >= 0.3 && first.end - onset >= 0.06) {
    const rms = (a: number, b: number) => {
      const left = Math.floor(a * rate), right = Math.min(samples.length, Math.floor(b * rate));
      let power = 0;
      for (let i = left; i < right; i++) power += samples[i] ** 2;
      return Math.sqrt(power / Math.max(1, right - left));
    };
    const voice = rms(onset, first.end);
    if (voice > 0 && rms(0, onset - 0.1) < voice / 8) {
      bounds[first.id] = { start: onset - 0.09, end: first.end, leadingSpeech: true };
    }
  }
  onSpeechAnalyzed?.(
    regions !== null,
    bounds,
    regions?.map((range) => ({
      start: range.start + offset,
      end: range.end + offset,
    })),
  );
  const timed = local.map((word) => {
    const measured = bounds?.[word.id];
    if (!measured) return word;
    return {
      ...word,
      start: measured.leadingSpeech ? measured.start - offset : word.start,
      end: measured.trailingSpeech ? measured.end - offset : word.end,
    };
  });
  const candidates = [
    ...silenceCuts(samples, rate, timed, clip),
    ...(regions
      ? nonSpeechCuts(samples.length / rate, timed, regions, clip, allowSpeechDetectionAlone)
      : []),
  ];
  const spoken = timed.filter((word) => !isNonSpeechMarker(word.text));
  const quiet = finalQuietCuts(samples.length / rate, candidates, [
    ...spoken,
    ...(regions || []),
  ]);
  // Isolated event classification supplies independent evidence for a
  // throat-clear even when the speech activity detector fires on the sound.
  const nonSpeech = regions ? await detectedThroatClears(samples, rate, spoken, regions) : [];
  return [...quiet, ...nonSpeech].map((c) => ({
    clip,
    start: c.start + offset,
    end: c.end + offset,
  }));
}
