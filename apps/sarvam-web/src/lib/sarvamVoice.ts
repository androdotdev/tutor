/**
 * Sarvam REST wrappers (Saaras v4 STT + Bulbul v3 TTS), adapted from
 * packages/voice so the hosted Next.js app deploys standalone on Vercel.
 */

export const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
export const SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech";
export const MAX_TTS_CHARS = 2_000;
export const MAX_API_CHARS = 2_500;

const MIME_BY_CODEC: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  opus: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  linear16: "audio/wav",
};

export interface TranscriptionOptions {
  apiKey: string;
  model?: string;
  mode?: string;
  languageCode?: string;
  keyterms?: string[];
  mimeType?: string;
  filename?: string;
}

export interface TranscriptionResult {
  transcript: string;
  languageCode?: string;
  languageProbability?: number;
}

export async function transcribeAudio(
  audio: Uint8Array,
  opts: TranscriptionOptions,
): Promise<TranscriptionResult> {
  if (!audio.byteLength) throw new Error("transcribe: audio is empty");
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: opts.mimeType ?? "audio/wav" }), opts.filename ?? "clip.wav");
  form.append("model", opts.model ?? "saaras:v4");
  if (opts.mode) form.append("mode", opts.mode);
  if (opts.languageCode) form.append("language_code", opts.languageCode);
  if (opts.keyterms?.length) form.append("keyterms", JSON.stringify(opts.keyterms));

  const res = await fetch(SARVAM_STT_URL, {
    method: "POST",
    headers: { "api-subscription-key": opts.apiKey },
    body: form,
    signal: AbortSignal.timeout(18_000),
  });
  const raw = await res.text();
  if (!res.ok) {
    let detail = raw.slice(0, 400);
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string }; detail?: string };
      if (parsed.error?.message) detail = parsed.error.message;
      else if (parsed.detail) detail = parsed.detail;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(`Sarvam STT HTTP ${res.status}: ${detail || res.statusText}`);
  }
  const payload = JSON.parse(raw) as {
    transcript?: unknown;
    language_code?: unknown;
    language_probability?: unknown;
  };
  if (typeof payload.transcript !== "string") throw new Error("Sarvam STT returned no transcript");
  return {
    transcript: payload.transcript.trim(),
    languageCode: typeof payload.language_code === "string" ? payload.language_code : undefined,
    languageProbability:
      typeof payload.language_probability === "number" ? payload.language_probability : undefined,
  };
}

export interface SpeechOptions {
  apiKey: string;
  model?: string;
  languageCode?: string;
  outputAudioCodec?: string;
}

export interface SpeechAudio {
  audio: Buffer;
  mimeType: string;
}

export async function textToSpeech(text: string, opts: SpeechOptions): Promise<SpeechAudio> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("speak: text is empty");
  if (trimmed.length > MAX_API_CHARS) throw new Error(`speak: text exceeds Sarvam limit ${MAX_API_CHARS}`);
  const body: Record<string, unknown> = {
    text: trimmed,
    language_code: opts.languageCode ?? "en-IN",
    model: opts.model ?? "bulbul:v3",
    output_audio_codec: opts.outputAudioCodec ?? "wav",
  };
  const res = await fetch(SARVAM_TTS_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "api-subscription-key": opts.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(18_000),
  });
  const raw = await res.text();
  if (!res.ok) {
    let detail = raw.slice(0, 400);
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } };
      if (parsed.error?.message) detail = parsed.error.message;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(`Sarvam TTS HTTP ${res.status}: ${detail || res.statusText}`);
  }
  const payload = JSON.parse(raw) as { audios?: unknown };
  const audios = Array.isArray(payload.audios)
    ? payload.audios.filter((a): a is string => typeof a === "string")
    : [];
  if (!audios.length || !audios.join("")) throw new Error("Sarvam TTS returned no audio");
  const codec = (opts.outputAudioCodec ?? "wav").toLowerCase();
  return { audio: Buffer.from(audios.join(""), "base64"), mimeType: MIME_BY_CODEC[codec] ?? "application/octet-stream" };
}

/** Split text on sentence boundaries (including Devanagari danda). */
export function splitText(text: string, limit = MAX_TTS_CHARS): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const max = Math.max(1, Math.min(limit, MAX_API_CHARS));
  if (clean.length <= max) return [clean];
  const pieces = clean.split(/(?<=[.!?।\n])\s+|\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const piece of pieces) {
    if (piece.length > max) {
      flush();
      for (let i = 0; i < piece.length; i += max) chunks.push(piece.slice(i, i + max).trim());
      continue;
    }
    const next = current ? `${current} ${piece}` : piece;
    if (next.length > max) {
      flush();
      current = piece;
    } else current = next;
  }
  flush();
  return chunks;
}

/** Strip Markdown formatting so Bulbul never reads stars or backticks aloud. */
export function markdownToSpeech(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, "\n");
  text = text.replace(/(?:```|~~~)[\s\S]*?(?:```|~~~)/g, " Code example. ");
  text = text.replace(/`([^`\n]+)`/g, "$1");
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/<[^>]+>/g, " ");
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}>\s?/gm, "");
  text = text.replace(/^\s{0,3}[-*+]\s+/gm, "");
  text = text.replace(/^\s{0,3}\d+[.)]\s+/gm, "");
  text = text.replace(/(\*\*|__)(.*?)\1/g, "$2");
  text = text.replace(/(\*|_)([^*_\n]+)\1/g, "$2");
  return text.replace(/[*`~#]+/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n+ */g, "\n").trim();
}
