import type { Word } from "./model.ts";
import type { AudioRange } from "./audio-final-check.ts";
import type { InferenceSession } from "onnxruntime-web";

const rate = 16000;
const fftSize = 512;
const bands = 64;
const frames = 96;
const placements = [3200, 4800, 6400];
let session: Promise<InferenceSession> | undefined;

// Logistic head fitted on separate CC0 throat-clear and speech recordings.
// Sample 4 is an evaluation recording and does not contribute to these weights.
const classes = [0, 27, 32, 33, 34, 36, 39, 41, 42, 43, 45, 53, 54, 279];
const weights = [
  -0.35521649, -0.36223744, -0.55512569, 0.12070277, 0.10999243, 0.15500439,
  0.0852708, 0.11065807, 0.08593096, 0.06960549, 0.17413727, 0.04229954,
  -0.06802723, -0.2095027,
];
const bias = -4.1185071;

async function loadClassifier() {
  return (session ??= import("onnxruntime-web/wasm").then(async (ort) => {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = location.origin + "/speech/";
    const response = await fetch(
      location.origin + "/speech/throat-events.onnx",
      {
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok) throw Error("Acoustic classifier unavailable");
    return ort.InferenceSession.create(await response.arrayBuffer(), {
      executionProviders: ["wasm"],
    });
  }));
}

export function isolatedAudioEvents(
  samples: Float32Array,
  sampleRate: number,
  words: Pick<Word, "start" | "end">[],
): AudioRange[] {
  if (sampleRate !== rate || samples.length < rate * 0.14 || !words.length)
    return [];
  const step = rate / 100;
  const levels = new Float32Array(Math.floor(samples.length / step));
  for (let frame = 0; frame < levels.length; frame++) {
    let power = 0;
    const offset = frame * step;
    for (let i = offset; i < offset + step; i++) power += samples[i] ** 2;
    levels[frame] = Math.sqrt(power / step);
  }
  const sorted = levels.slice().sort();
  const percentile = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
  const threshold = Math.max(
    0.00065,
    Math.min(0.01, percentile(0.15) * 4.5),
    percentile(0.67) * 0.055,
  );
  const candidates: AudioRange[] = [];
  let first = -1;
  let last = -1;
  for (let i = 0; i <= levels.length; i++) {
    const loud = i < levels.length && levels[i] >= threshold;
    if (first !== -1 && (i - last > 6 || i === levels.length)) {
      const start = first / 100;
      const end = (last + 1) / 100;
      if (
        end - start >= 0.14 &&
        end - start <= 0.72 &&
        first >= 6 &&
        levels.length - last >= 6 &&
        !words.some(
          (word) => word.start < end + 0.04 && word.end > start - 0.04,
        )
      )
        candidates.push({ start, end });
      first = -1;
    }
    if (loud) {
      if (first === -1) first = i;
      last = i;
    }
  }
  return candidates;
}

const hann = Float64Array.from(
  { length: 400 },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 400),
);
const reverse = Uint16Array.from({ length: fftSize }, (_, i) => {
  let j = 0;
  for (let bit = 0; bit < 9; bit++) j = (j << 1) | ((i >> bit) & 1);
  return j;
});
const mel = (hz: number) => 1127 * Math.log1p(hz / 700);
const floor = mel(125);
const spacing = (mel(7500) - floor) / (bands + 1);
const melBins = Array.from({ length: fftSize / 2 + 1 }, (_, bin) => {
  const center = (mel((bin * rate) / fftSize) - floor) / spacing - 1;
  const left = Math.floor(center);
  return { left, fraction: center - left };
});
const cosine = Float64Array.from({ length: fftSize / 2 }, (_, i) =>
  Math.cos((2 * Math.PI * i) / fftSize),
);
const sine = Float64Array.from(
  { length: fftSize / 2 },
  (_, i) => -Math.sin((2 * Math.PI * i) / fftSize),
);

export function soundEventPatches(
  samples: Float32Array,
  { start, end }: AudioRange,
) {
  const from = Math.round(start * rate);
  const count = Math.round(end * rate) - from;
  let power = 0;
  for (let i = from; i < from + count; i++) power += samples[i] ** 2;
  const gain = Math.min(12, 0.08 / Math.sqrt(power / count));
  const patchSize = frames * bands;
  const result = new Float32Array(placements.length * patchSize);
  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);
  const energies = new Float64Array(bands);
  for (const [patch, placement] of placements.entries()) {
    for (let frame = 0; frame < frames; frame++) {
      real.fill(0);
      imag.fill(0);
      const startSample = frame * 160 - placement;
      for (let i = 0; i < hann.length; i++) {
        const source = startSample + i;
        if (source >= 0 && source < count)
          real[reverse[i]] = samples[from + source] * hann[i] * gain;
      }
      // In-place radix-2 FFT. The precomputed permutation and twiddles are
      // reused for every frame and keep the result aligned with YAMNet.
      for (let width = 2; width <= fftSize; width *= 2) {
        const half = width / 2;
        for (let offset = 0; offset < fftSize; offset += width) {
          for (let j = 0; j < half; j++) {
            const a = offset + j;
            const b = a + half;
            const k = (j * fftSize) / width;
            const r = real[b] * cosine[k] - imag[b] * sine[k];
            const i = real[b] * sine[k] + imag[b] * cosine[k];
            real[b] = real[a] - r;
            imag[b] = imag[a] - i;
            real[a] += r;
            imag[a] += i;
          }
        }
      }
      energies.fill(0);
      for (let bin = 1; bin < melBins.length; bin++) {
        const { left, fraction } = melBins[bin];
        const magnitude = Math.hypot(real[bin], imag[bin]);
        if (left >= 0 && left < bands)
          energies[left] += magnitude * (1 - fraction);
        if (left + 1 >= 0 && left + 1 < bands)
          energies[left + 1] += magnitude * fraction;
      }
      for (let i = 0; i < bands; i++)
        result[patch * patchSize + frame * bands + i] = Math.log(
          energies[i] + 0.001,
        );
    }
  }
  return result;
}

export function throatClearScore(scores: ArrayLike<number>, start: number) {
  let score = bias;
  for (const [i, label] of classes.entries())
    score +=
      weights[i] *
      Math.log(Math.max(0.0001, Math.min(1, scores[start + label])));
  return 1 / (1 + Math.exp(-score));
}

export async function detectedThroatClears(
  samples: Float32Array,
  sampleRate: number,
  words: Pick<Word, "start" | "end">[],
  voiced: AudioRange[] = [],
): Promise<AudioRange[]> {
  const detected = isolatedAudioEvents(samples, sampleRate, words);
  const candidates = detected.map((range) => ({ ...range, votes: 2 }));
  // Energy-based grouping misses short events attached to a later take.
  // Submit an independently bounded island only outside every timed word.
  if (sampleRate === rate && words.length) {
    for (const region of voiced) {
      const duration = region.end - region.start;
      if (duration < 0.14 || duration > 0.55 ||
          words.some((word) => word.start < region.end - 0.005 &&
            word.end > region.start + 0.005) ||
          detected.some((range) => range.start < region.end && range.end > region.start))
        continue;
      candidates.push({ ...region, votes: 3 });
    }
  }
  if (!candidates.length) return [];
  try {
    const [model, { Tensor }] = await Promise.all([
      loadClassifier(),
      import("onnxruntime-web/wasm"),
    ]);
    const cuts: AudioRange[] = [];
    for (const candidate of candidates) {
      const patches = soundEventPatches(samples, candidate);
      const { scores } = await model.run({
        patches: new Tensor("float32", patches, [
          placements.length,
          frames,
          bands,
        ]),
      });
      const votes = placements.filter(
        (_, index) =>
          throatClearScore(scores.data as Float32Array, index * 521) >= 0.86,
      );
      if (votes.length >= candidate.votes) {
        let start = Math.max(0, candidate.start - 0.035);
        let end = Math.min(samples.length / rate, candidate.end + 0.035);
        for (const word of words) {
          if (word.start < candidate.start) start = Math.max(start, word.end);
          else end = Math.min(end, word.start);
        }
        if (end > start) cuts.push({ start, end });
      }
    }
    return cuts;
  } catch {
    session = undefined;
    // The existing speech detector remains authoritative when this optional
    // model cannot run. An unavailable score never authorizes an edit.
    return [];
  }
}
