export const CLEAN_AUDIO_MIME = "audio/mp4";

export function cleanAudioOutput(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 1800)
    throw Error("Invalid audio range.");
  return [
    "-map", "0:a:0", "-vn",
    // Fill leading and trailing silence so the new audio stays aligned to the source.
    "-af", "aresample=async=1:first_pts=0,highpass=f=65,afftdn=nr=14:nf=-45:tn=1:gs=5,apad",
    "-t", String(duration), "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
  ];
}
