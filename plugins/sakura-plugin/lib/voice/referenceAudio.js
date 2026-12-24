import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function mimeFromFileName(fileName = "") {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".amr") return "audio/amr";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".m4a") return "audio/mp4";
  if (ext === ".ogg" || ext === ".opus") return "audio/ogg";
  if (ext === ".flac") return "audio/flac";
  return "audio/wav";
}

export async function loadAudioSource(source, timeoutMs = 180000) {
  if (typeof source !== "string" || !source.trim()) return null;

  const normalized = source.trim();
  if (/^https?:\/\//i.test(normalized)) {
    const url = new URL(normalized);
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const fileName = path.basename(url.pathname) || "reference.wav";
    return {
      buffer: Buffer.from(await response.arrayBuffer()),
      fileName,
      mimeType: response.headers.get("content-type") || mimeFromFileName(fileName),
    };
  }

  if (normalized.startsWith("base64://")) {
    return {
      buffer: Buffer.from(normalized.slice("base64://".length), "base64"),
      fileName: "reference.wav",
      mimeType: "audio/wav",
    };
  }

  const filePath = normalized.startsWith("file://") ? fileURLToPath(normalized) : normalized;
  if (!path.isAbsolute(filePath) && !fs.existsSync(filePath)) return null;
  const fileName = path.basename(filePath) || "reference.wav";
  return {
    buffer: fs.readFileSync(filePath),
    fileName,
    mimeType: mimeFromFileName(fileName),
  };
}
