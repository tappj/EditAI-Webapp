import { GifReader } from "omggif";

export function isGif(mime: string | undefined, name: string) {
  return mime?.toLowerCase() === "image/gif" ||
    ((!mime || mime === "application/octet-stream") && /\.gif$/i.test(name));
}

// Canvas normally samples the first frame of an animated <img>. Compose frames
// explicitly on the timeline clock so seeking, pausing and export agree.
export async function loadGif(source: string | Blob) {
  const data = typeof source === "string" ? await fetch(source) : source;
  if (data instanceof Response && !data.ok) throw Error("This GIF could not be opened.");
  const bytes = new Uint8Array(await data.arrayBuffer());
  const reader = new GifReader(bytes);
  const { width, height } = reader;
  if (!width || !height || width * height > 16_777_216 || !reader.numFrames())
    throw Error("This GIF could not be opened.");

  const frames = Array.from({ length: reader.numFrames() }, (_, index) => {
    const info = reader.frameInfo(index);
    const codeSize = bytes[info.data_offset];
    if (info.width < 1 || info.height < 1 || info.palette_offset == null ||
        codeSize < 2 || codeSize > 8 ||
        info.x + info.width > width || info.y + info.height > height)
      throw Error("This GIF could not be opened.");
    return info;
  });
  let seconds = 0;
  const ends = frames.map(({ delay }) => seconds += delay < 2 ? 0.1 : delay / 100);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const pixels = context.createImageData(width, height);
  let current = -1;
  let previous: Uint8ClampedArray | undefined;

  function compose(index: number) {
    const prior = frames[current];
    if (prior?.disposal === 2) {
      for (let row = prior.y; row < prior.y + prior.height; row++) {
        const start = (row * width + prior.x) * 4;
        pixels.data.fill(0, start, start + prior.width * 4);
      }
    } else if (prior?.disposal === 3 && previous) {
      pixels.data.set(previous);
    }
    if (frames[index].disposal === 3) {
      previous ??= new Uint8ClampedArray(pixels.data.length);
      previous.set(pixels.data);
    }
    reader.decodeAndBlitFrameRGBA(index, pixels.data);
    current = index;
  }

  return (time: number) => {
    const local = Math.max(0, time) % seconds;
    let start = 0;
    let end = ends.length - 1;
    while (start < end) {
      const middle = (start + end) >>> 1;
      if (local < ends[middle]) end = middle;
      else start = middle + 1;
    }
    if (current === start) return canvas;
    if (start < current) {
      current = -1;
      pixels.data.fill(0);
    }
    while (current < start) compose(current + 1);
    context.putImageData(pixels, 0, 0);
    return canvas;
  };
}
