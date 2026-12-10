export const CLEAN_AUDIO_MIME = "audio/mp4";
export const CLEAN_AUDIO_VERSION = 2;

export function cleanAudioPCM(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 1800)
    throw Error("Invalid audio range.");
  return [
    "-map", "0:a:0", "-vn",
    "-af", "aresample=48000:async=1:first_pts=0,highpass=f=65,afftdn=nr=18:nf=-43:tn=1:gs=8,aformat=channel_layouts=mono|stereo,apad",
    "-t", String(duration), "-c:a", "pcm_s16le", "-f", "wav",
  ];
}

// FFmpeg's WAV header records whether the original was mono or stereo.
export function cleanupSamples(wav: Uint8Array) {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let channels = 0;
  for (let i = 12; i + 8 <= wav.length;) {
    const tag = view.getUint32(i);
    const size = view.getUint32(i + 4, true);
    if (tag === 0x666d7420 && size >= 16 && i + 24 <= wav.length)
      channels = view.getUint16(i + 10, true);
    if (tag === 0x64617461 && (channels === 1 || channels === 2))
      return { pcm: wav.subarray(i + 8, i + 8 + size), channels };
    i += 8 + size + (size % 2);
  }
  throw Error("This clip’s audio could not be cleaned.");
}

export const cleanAudioInput = (channels: number) =>
  ["-f", "s16le", "-ar", "48000", "-ac", String(channels)];
export const cleanAudioOutput = ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"];
