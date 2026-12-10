import "./prepare-ocr.mjs";
import { createHash } from "node:crypto";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
await mkdir("public/speech", { recursive: true });
await copyFile("node_modules/@micdrop/rnnoise/wasm/rnnoise.wasm", "public/speech/rnnoise.wasm");
await copyFile(
  "node_modules/@ricky0123/vad-web/dist/silero_vad_legacy.onnx",
  "public/speech/silero_vad_legacy.onnx",
);
for (const name of [
  "ort-wasm-simd-threaded.wasm",
  "ort-wasm-simd-threaded.mjs",
])
  await copyFile(
    "node_modules/onnxruntime-web/dist/" + name,
    "public/speech/" + name,
  );

const target = "public/speech/throat-events.onnx";
const checksum =
  "0a1f3b050ebfdfa651e78fb12714c3c1fe750ceebd58529818a1ddddec515688";
const matches = (bytes) =>
  createHash("sha256").update(bytes).digest("hex") === checksum;
if (!matches(await readFile(target).catch(() => Buffer.alloc(0)))) {
  const response = await fetch(
    "https://huggingface.co/audiojs/yamnet/resolve/main/yamnet.fp16.onnx",
    { signal: AbortSignal.timeout(60000) },
  );
  if (!response.ok) throw Error("Could not download the acoustic classifier.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!matches(bytes)) throw Error("Acoustic classifier checksum mismatch.");
  await writeFile(target, bytes);
}
