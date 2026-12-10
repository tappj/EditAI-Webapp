type Rnnoise = {
  memory: WebAssembly.Memory;
  _initialize(): void;
  rnnoise_get_frame_size(): number;
  rnnoise_create(model: number): number;
  rnnoise_destroy(state: number): void;
  rnnoise_process_frame(state: number, output: number, input: number): number;
  malloc(size: number): number;
  free(pointer: number): void;
};
let model: Promise<Rnnoise> | undefined;
function loadModel(loadWasm: () => Promise<ArrayBuffer>) {
  return model ??= loadWasm().then(async (bytes) => {
    const compiled = await WebAssembly.compile(bytes);
    const instance = await WebAssembly.instantiate(compiled, {
      env: { emscripten_notify_memory_growth() {} },
    });
    const rnnoise = instance.exports as unknown as Rnnoise;
    rnnoise._initialize();
    return rnnoise;
  }).catch((error) => {
    model = undefined;
    throw error;
  });
}

/** Mono or stereo 48 kHz signed PCM. Keep the original channel layout and sample count. */
export async function denoiseSpeech(pcm: Uint8Array, channels: number, loadWasm: () => Promise<ArrayBuffer>, signal?: AbortSignal) {
  const rnnoise = await loadModel(loadWasm);
  const frames: { state: number; pointer: number }[] = [];
  const frame = new Float32Array(rnnoise.rnnoise_get_frame_size());
  const input = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const bytes = new Uint8Array(pcm.length);
  const output = new DataView(bytes.buffer);
  const sampleBytes = channels * 2;
  const stride = frame.length * sampleBytes;
  // RNNoise 0.2 returns audio two 10 ms frames behind. Flush both frames to keep
  // the rendered voice aligned with the picture and retain the end of the take.
  let speechFrames = 0;
  const levels: number[] = [];
  const likelySpeech: boolean[] = [];
  try {
    for (let channel = 0; channel < channels; channel++) {
      const state = rnnoise.rnnoise_create(0);
      const pointer = rnnoise.malloc(frame.byteLength);
      frames.push({ state, pointer });
      if (!state || !pointer) throw Error("The audio cleanup model ran out of memory.");
    }
    for (let offset = 0; offset < input.byteLength + 2 * stride; offset += stride) {
      if (offset && offset % (stride * 100) === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
      let likelihood = 0;
      let power = 0;
      for (const [channel, { state, pointer }] of frames.entries()) {
        for (let i = 0; i < frame.length; i++) {
          const p = offset + i * sampleBytes + channel * 2;
          frame[i] = p + 1 < input.byteLength ? input.getInt16(p, true) : 0;
          power += frame[i] * frame[i];
        }
        new Float32Array(rnnoise.memory.buffer, pointer, frame.length).set(frame);
        likelihood = Math.max(likelihood, rnnoise.rnnoise_process_frame(state, pointer, pointer));
        frame.set(new Float32Array(rnnoise.memory.buffer, pointer, frame.length));
        for (let i = 0; i < frame.length; i++) {
          const p = offset - 2 * stride + i * sampleBytes + channel * 2;
          if (p < 0 || p + 1 >= output.byteLength) continue;
          // A dry floor keeps quiet syllables and nearby action audible.
          const sample = 0.18 * input.getInt16(p, true) + 0.82 * frame[i];
          output.setInt16(p, Math.max(-32768, Math.min(32767, Math.round(sample))), true);
        }
      }
      if (likelihood > 0.8) speechFrames++;
      likelySpeech.push(likelihood >= 0.35);
      const level = Math.sqrt(power / (frame.length * channels));
      if (level > 32) levels.push(level);
    }
    // Music, action and silent shots keep the spectral cleanup rather than
    // applying a speech mask to sounds the voice model was not trained for.
    levels.sort((a, b) => a - b);
    const dynamic = levels[Math.floor(levels.length * 0.85)] >
      2 * levels[Math.floor(levels.length * 0.15)];
    if (speechFrames < 25 || !dynamic) return { pcm, speechFrames };

    // Duck only sustained gaps, with speech guards and short ramps at both ends.
    // Quiet syllables and short breaths stay at their natural relative level.
    for (let start = 0; start < likelySpeech.length;) {
      if (likelySpeech[start]) { start++; continue; }
      let end = start + 1;
      while (end < likelySpeech.length && !likelySpeech[end]) end++;
      const from = (start + 10) * stride;
      const to = Math.min(bytes.length, (end - 10) * stride);
      const ramp = 6 * stride;
      for (let p = from; p + 1 < to; p += 2) {
        const depth = Math.min(1, (p - from) / ramp, (to - p) / ramp);
        output.setInt16(p, Math.round(output.getInt16(p, true) * (1 - 0.5 * depth)), true);
      }
      start = end;
    }
    return { pcm: bytes, speechFrames };
  } finally {
    for (const { state, pointer } of frames) {
      if (state) rnnoise.rnnoise_destroy(state);
      rnnoise.free(pointer);
    }
  }
}
