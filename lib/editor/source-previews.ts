export type SourcePreview = {
  base64JPEG: string;
  frames: { source: number; timeSeconds: number }[];
};

type PreviewSource = { source: number; url: string; duration: number };
const rowHeight = 256;
const tileWidth = 216;

function waitForFrame(video: HTMLVideoElement, event: string, load: () => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", unavailable);
      signal?.removeEventListener("abort", unavailable);
      if (error) reject(error);
      else resolve();
    };
    const ready = () => finish();
    const unavailable = () => finish(Error("A footage preview could not be loaded."));
    const timer = setTimeout(unavailable, 3500);
    video.addEventListener(event, ready, { once: true });
    video.addEventListener("error", unavailable, { once: true });
    signal?.addEventListener("abort", unavailable, { once: true });
    if (signal?.aborted) unavailable();
    else load();
  });
}

export async function collectSourcePreviews(
  sources: PreviewSource[],
  budget: number,
  signal?: AbortSignal,
): Promise<SourcePreview[]> {
  if (budget < 16_000 || !sources.length) return [];
  const chosen = Array.from({ length: Math.min(24, sources.length) }, (_, index) =>
    sources[Math.floor(index * sources.length / Math.min(24, sources.length))]);
  const sheets: SourcePreview[] = [];
  for (let offset = 0; offset < chosen.length; offset += 6) {
    const group = chosen.slice(offset, offset + 6);
    const canvas = document.createElement("canvas");
    canvas.width = tileWidth * 4;
    canvas.height = rowHeight * Math.ceil(group.length / 2);
    const context = canvas.getContext("2d");
    if (!context) return sheets;
    context.fillStyle = "#111827";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const frames: SourcePreview["frames"] = [];
    for (const [index, entry] of group.entries()) {
      signal?.throwIfAborted();
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      try {
        await waitForFrame(video, "loadeddata", () => { video.src = entry.url; }, signal);
        const duration = Math.min(entry.duration, video.duration);
        if (!(duration > 0 && video.videoWidth && video.videoHeight)) continue;
        for (const [sample, fraction] of [0.2, 0.72].entries()) {
          const timeSeconds = Math.floor(duration * fraction * 100) / 100;
          if (Math.abs(video.currentTime - timeSeconds) > 0.001)
            await waitForFrame(video, "seeked", () => { video.currentTime = timeSeconds; }, signal);
          const x = (index % 2 * 2 + sample) * tileWidth;
          const y = Math.floor(index / 2) * rowHeight;
          const scale = Math.min(tileWidth / video.videoWidth, 230 / video.videoHeight);
          const width = video.videoWidth * scale;
          const height = video.videoHeight * scale;
          context.drawImage(video, x + (tileWidth - width) / 2, y, width, height);
          context.font = "15px sans-serif";
          context.fillStyle = "#fff";
          context.fillText(`Source ${entry.source} · ${timeSeconds.toFixed(2)}s`, x + 8, y + 249);
          frames.push({ source: entry.source, timeSeconds });
        }
      } catch {
        signal?.throwIfAborted();
      } finally {
        video.removeAttribute("src");
        video.load();
      }
    }
    if (!frames.length) continue;
    const perSheet = Math.min(125_000, Math.floor(budget / Math.ceil((chosen.length - offset) / 6)));
    for (const quality of [0.72, 0.54, 0.38, 0.22]) {
      const base64JPEG = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (!base64JPEG || base64JPEG.length > perSheet) continue;
      sheets.push({ base64JPEG, frames });
      budget -= base64JPEG.length;
      break;
    }
  }
  return sheets;
}
