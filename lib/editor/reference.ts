import { wavFile } from "./voice.ts";
import {
  referenceTextObservations,
  type TextObservation,
} from "./reference-observations.ts";
import { referenceFontGuide } from "./reference-font-guide.ts";
import {
  audioEvidence,
  longestReferenceSpeechGap,
  referenceSpeechWindows,
  referenceShotSamples,
  temporalEvidence,
  type TemporalSample,
} from "./reference-metrics.ts";
import { speechRegions } from "./speech-regions";
export type Reference = {
  kind: "image" | "video";
  name: string;
  width: number;
  height: number;
  duration: number | null;
  safePlacement: boolean;
  speechAudio?: File;
  frames: {
    base64JPEG: string;
    timeSeconds: number | null;
    role?: "detail" | "motion" | "fontGuide";
    times?: number[];
    repeatTransitions?: number;
    sceneOverview?: true;
  }[];
  textObservations?: TextObservation[];
  temporal?: ReturnType<typeof temporalEvidence>;
  audio?:
    | (ReturnType<typeof audioEvidence> & { speechWindows?: { start: number; end: number }[] })
    | { status: "unavailable"; quietWindows: []; quietFraction: null };
};
export async function makeReference(
  file: File,
  progress: (message: string) => void = () => {},
  converted = false,
): Promise<Reference> {
  if (!/^(image|video)\//.test(file.type))
    throw Error("Choose an image or video reference.");
  if (!converted && file.size > 100 * 1024 * 1024)
    throw Error("Choose a reference smaller than 100 MB.");
  const url = URL.createObjectURL(file),
    canvas = document.createElement("canvas");
  let video: HTMLVideoElement | undefined;
  const frames: Reference["frames"] = [];
  const capture = (
    el: CanvasImageSource,
    w: number,
    h: number,
    t: number | null,
  ) => {
    if (!(w > 0 && h > 0))
      throw Error("Reference video has no readable frames.");
    const scale = Math.min(1, 1280 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")!.drawImage(el, 0, 0, canvas.width, canvas.height);
    let jpeg = "";
    for (const quality of [0.9, 0.75, 0.55, 0.4]) {
      jpeg = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (jpeg.length <= 500_000) break;
    }
    if (jpeg.length > 500_000)
      throw Error("This reference image is too detailed. Try a smaller image.");
    frames.push({
      base64JPEG: jpeg,
      timeSeconds: t,
      role: "detail",
    });
  };
  try {
    if (file.type.startsWith("image/")) {
      const image = new Image();
      image.src = url;
      await image.decode();
      capture(image, image.naturalWidth, image.naturalHeight, null);
      return {
        kind: "image",
        name: file.name.slice(0, 255),
        width: image.naturalWidth,
        height: image.naturalHeight,
        duration: null,
        safePlacement: true,
        frames,
        textObservations: await referenceTextObservations(frames),
      };
    }
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Reference video could not be opened.")),
          15000,
        );
        video!.onloadeddata = () => {
          clearTimeout(timer);
          if (video!.videoWidth > 0 && video!.videoHeight > 0) resolve();
          else reject(Error("Reference video has no readable frames."));
        };
        video!.onloadedmetadata = () => {
          if (
            !Number.isFinite(video!.duration) ||
            video!.duration <= 0 ||
            video!.duration > 1800
          ) {
            clearTimeout(timer);
            reject(Error("Choose a reference video up to 30 minutes."));
          }
        };
        video!.onerror = () => {
          clearTimeout(timer);
          reject(Error("This browser cannot open the reference video."));
        };
        video!.src = url;
      });
    } catch (error) {
      if (
        converted ||
        (error as Error).message ===
          "Choose a reference video up to 30 minutes."
      )
        throw error;
      video.pause();
      video.removeAttribute("src");
      video.load();
      progress("Preparing reference video");
      const { toMP4 } = await import("./media");
      const compatible = await toMP4(
        file,
        (n) => progress(`Preparing reference video · ${Math.round(n * 100)}%`),
        30,
        1280,
      );
      return await makeReference(
        new File([compatible], file.name, { type: "video/mp4" }),
        progress,
        true,
      );
    }
    const duration = video.duration,
      width = video.videoWidth,
      height = video.videoHeight;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 1800)
      throw Error("Choose a reference video up to 30 minutes.");
    const seek = async (time: number) => {
      const target = Math.min(duration - 0.001, Math.max(0, time));
      if (
        Math.abs(video!.currentTime - target) < 0.0001 &&
        video!.readyState >= 2
      )
        return;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("Reference frame could not be read.")),
          10000,
        );
        video!.onseeked = () => {
          clearTimeout(timer);
          resolve();
        };
        video!.currentTime = target;
      });
    };
    // Dense low-resolution scan stays on this device. Only selected detail frames,
    // eight ordered strips and bounded numeric measurements are sent when prompted.
    const scan = document.createElement("canvas");
    scan.width = 48;
    scan.height = 48;
    const ctx = scan.getContext("2d", { willReadFrequently: true })!;
    const count = Math.min(900, Math.max(2, Math.ceil(duration * 6) + 1));
    const samples: TemporalSample[] = [];
    let prior: Uint8ClampedArray | undefined;
    for (let i = 0; i < count; i++) {
      const time = Math.min(duration - 0.001, (i * duration) / (count - 1));
      await seek(time);
      ctx.drawImage(video, 0, 0, 48, 48);
      const pixels = ctx.getImageData(0, 0, 48, 48).data;
      let change = 0;
      if (prior)
        for (let p = 0; p < pixels.length; p += 4)
          change +=
            (Math.abs(pixels[p] - prior[p]) +
              Math.abs(pixels[p + 1] - prior[p + 1]) +
              Math.abs(pixels[p + 2] - prior[p + 2])) /
            (255 * 3 * 48 * 48);
      samples.push({ time, change });
      prior = pixels;
      if (i % 30 === 0)
        progress(
          `Measuring reference motion · ${Math.round((i / count) * 100)}%`,
        );
    }
    const temporal = temporalEvidence(samples, duration);
    progress("Checking reference audio and speech");
    let audio: Reference["audio"] = {
      status: "unavailable",
      quietWindows: [],
      quietFraction: null,
    };
    // Preserve a short mono track locally for explicit speech-matching consent.
    let ac: AudioContext | undefined;
    let speechAudio: File | undefined;
    try {
      if (duration > 180) throw Error("Audio sampling is limited to three minutes.");
      ac = new AudioContext({ sampleRate: 16000 });
      const decoded = await ac.decodeAudioData(await file.arrayBuffer());
      const mono = new Float32Array(decoded.length);
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        const data = decoded.getChannelData(channel);
        for (let i = 0; i < data.length; i++)
          mono[i] += data[i] / decoded.numberOfChannels;
      }
      audio = audioEvidence(mono, decoded.sampleRate);
      const detections = audio.status === "silent" ? [] : await speechRegions(mono, decoded.sampleRate);
      if (detections) audio.speechWindows = referenceSpeechWindows(detections, duration).slice(0, 100);
      if (duration <= 60 && audio.status === "measured" && (!detections || detections.length))
        speechAudio = wavFile(mono.subarray(0, Math.round(duration * decoded.sampleRate)), decoded.sampleRate, "Reference speech.wav");
    } catch {
      /* Some engines cannot decode an MP4 audio container. */
    } finally {
      await ac?.close();
    }
    // Cover the full reference and keep close-up samples near the opening.
    const detailTimes = Array.from(
      { length: 8 },
      (_, i) => (duration * (i + 0.5)) / 8,
    );
    // Sparse full-length sampling alone can skip short titles and one-word styles.
    if (duration > 1)
      for (const time of [0.75, duration > 2 && duration <= 20 ? 1.5 : 0.95])
        if (detailTimes.every((other) => Math.abs(other - time) > 0.05))
          detailTimes.push(time);
    const speechGap = audio.status !== "unavailable" && longestReferenceSpeechGap(audio.speechWindows);
    if (speechGap) {
      // Keep a full-detail frame inside the cutaway, even when the regular
      // samples land on either side or happen to show a transition.
      const time = (speechGap.start + speechGap.end) / 2;
      if (detailTimes.every((other) => Math.abs(time - other) > 0.25)) {
        const closest = detailTimes.reduce(
          (best, current, index) =>
            current > 1 && (best === -1 ||
              Math.abs(current - time) < Math.abs(detailTimes[best] - time))
              ? index
              : best,
          -1,
        );
        if (closest !== -1) detailTimes[closest] = time;
      }
    }
    const sceneTimes: number[] = [];
    if (speechGap && speechGap.end - speechGap.start >= 3) {
      sceneTimes.push(...Array.from(
        { length: 6 },
        (_, i) => speechGap.start + (speechGap.end - speechGap.start) * (i + 0.5) / 6,
      ));
    }
    if (!sceneTimes.length && duration > 3 && duration <= 20) {
      // Sample short shots missed by the evenly spaced full-size frames.
      const boundaries = [0];
      const changes = samples
        .map((sample) => sample.change)
        .sort((a, b) => a - b);
      const threshold = Math.max(
        0.04,
        changes[Math.floor(changes.length / 2)] * 2,
      );
      for (const sample of samples)
        if (
          sample.change > threshold &&
          sample.time - boundaries.at(-1)! >= 0.24
        )
          boundaries.push(sample.time);
      boundaries.push(duration);
      const uncovered = boundaries
        .slice(1)
        .flatMap((end, index) => {
          const start = boundaries[index];
          return end - start >= 0.16 &&
            !detailTimes.some((time) => time > start && time < end)
            ? [{ time: (start + end) / 2, duration: end - start }]
            : [];
        })
        .sort((a, b) => a.duration - b.duration)
        .slice(0, 6)
        .map((shot) => shot.time);
      if (uncovered.length >= 2) {
        if (detailTimes.length < 10) detailTimes.push(uncovered[0]);
        for (const time of Array.from(
          { length: 6 },
          (_, i) => (duration * (i + 0.5)) / 6,
        )) {
          if (uncovered.length >= 6) break;
          if (uncovered.every((other) => Math.abs(other - time) > 0.24))
            uncovered.push(time);
        }
        uncovered.sort((a, b) => a - b);
        if (uncovered.length >= 6) sceneTimes.push(...uncovered);
      }
    }
    for (const time of detailTimes.sort((a, b) => a - b)) {
      await seek(time);
      capture(video, width, height, time);
    }
    progress("Preparing text and motion comparisons");
    const strip = document.createElement("canvas");
    const stripCtx = strip.getContext("2d")!;
    const centers = Array.from(
      { length: 4 },
      (_, n) => (duration * (n + 0.5)) / 4,
    );
    const slowCandidates = temporal.motionWindows
      .map((w, i, all) => ({
        center: (w.start + w.end) / 2,
        score:
          ((all[i - 1]?.change ?? w.change) +
            (all[i + 1]?.change ?? w.change)) /
          Math.max(0.00001, w.change),
      }))
      .sort((a, b) => b.score - a.score);
    for (const candidate of slowCandidates) {
      if (centers.length === 5) break;
      if (
        centers.every(
          (t) => Math.abs(t - candidate.center) > Math.min(0.5, duration / 20),
        )
      )
        centers.push(candidate.center);
    }
    if (centers.length < 5) centers.push(duration / 2);
    const windowAt = (start: number, step: number, tileHeight: number) => ({
      times: Array.from({ length: 6 }, (_, i) => start + i * step),
      tileHeight,
    });
    const shotSamples = duration > 20 ? referenceShotSamples(samples, duration) : [];
    const overview = Array.from({ length: Math.ceil(shotSamples.length / 6) }, (_, i) => {
      const times = shotSamples.slice(i * 6, i * 6 + 6);
      while (times.length < 6) times.push(times.at(-1)!);
      return { times, tileHeight: 282, sceneOverview: true as const };
    });
    const windows: { times: number[]; tileHeight: number; sceneOverview?: true }[] = [
      windowAt(0, 1 / 12, 360),
      windowAt(Math.min(0.46, duration / 3), Math.min(0.19, duration / 8), 360),
      ...centers
        .slice(0, (sceneTimes.length ? 4 : 5) - overview.length)
        .sort((a, b) => a - b)
        .map((center) => windowAt(center - 2.5 / 30, 1 / 30, 240)),
      ...(sceneTimes.length ? [{ times: sceneTimes, tileHeight: 360 }] : []),
      ...overview,
    ];
    for (const window of windows) {
      const tileScale = Math.min(window.tileHeight / height, 320 / width);
      const tileHeight = Math.max(1, Math.round(height * tileScale));
      const tileWidth = Math.max(1, Math.round(width * tileScale));
      strip.width = tileWidth * 6;
      strip.height = tileHeight;
      let stripPrior: Uint8ClampedArray | undefined,
        repeatTransitions = 0;
      const times: number[] = [];
      for (let i = 0; i < 6; i++) {
        const time = Math.max(0, Math.min(duration - 0.001, window.times[i]));
        await seek(time);
        stripCtx.drawImage(video, i * tileWidth, 0, tileWidth, tileHeight);
        times.push(time);
        ctx.drawImage(video, 0, 0, 48, 48);
        const pixels = ctx.getImageData(0, 0, 48, 48).data;
        let difference = 0;
        if (stripPrior) {
          for (let p = 0; p < pixels.length; p += 4)
            difference +=
              Math.abs(pixels[p] - stripPrior[p]) +
              Math.abs(pixels[p + 1] - stripPrior[p + 1]) +
              Math.abs(pixels[p + 2] - stripPrior[p + 2]);
          if (difference / (255 * 3 * 48 * 48) < 0.001) repeatTransitions++;
        }
        stripPrior = pixels;
      }
      frames.push({
        base64JPEG: strip.toDataURL("image/jpeg", 0.65).split(",")[1],
        timeSeconds: (times[0] + times[5]) / 2,
        role: "motion",
        times,
        repeatTransitions,
        ...(window.sceneOverview ? { sceneOverview: true } : {}),
      });
    }
    try {
      const guide = await referenceFontGuide();
      frames.push(guide);
    } catch {
      /* Font loading cannot block a reference. */
    }
    // Keep the authenticated request below its existing 2MB ceiling. Re-encode
    // detail frames if unusually textured footage exhausts the image budget.
    const sourceImages = frames.map((frame) => frame.base64JPEG);
    const textFrames = frames
      .filter((frame) => frame.role === "detail")
      .map((frame) => ({ ...frame }));
    for (const [quality, scale] of [
      [0.7, 1],
      [0.55, 1],
      [0.45, 1],
      [0.55, 0.8],
      [0.5, 0.7],
    ]) {
      if (frames.reduce((n, f) => n + f.base64JPEG.length, 0) <= 1_450_000)
        break;
      for (const [index, frame] of frames.entries()) {
        const image = new Image();
        image.src = "data:image/jpeg;base64," + sourceImages[index];
        await image.decode();
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas
          .getContext("2d")!
          .drawImage(image, 0, 0, canvas.width, canvas.height);
        frame.base64JPEG = canvas
          .toDataURL("image/jpeg", quality)
          .split(",")[1];
      }
    }
    if (
      frames.some((f) => f.base64JPEG.length > 500_000) ||
      frames.reduce((n, f) => n + f.base64JPEG.length, 0) > 1_500_000
    )
      throw Error("Reference frames are too large. Try a smaller reference.");
    return {
      kind: "video",
      name: file.name.slice(0, 255),
      width,
      height,
      duration,
      safePlacement: true,
      frames,
      temporal,
      audio,
      speechAudio,
      textObservations: await referenceTextObservations(textFrames),
    };
  } finally {
    if (video) {
      video.removeAttribute("src");
      video.load();
    }
    URL.revokeObjectURL(url);
  }
}
