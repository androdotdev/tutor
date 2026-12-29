// Sarvam AI speech-to-text (Saaras) wrapper.
//
// `transcribeAudio(audio, opts)` posts one clip (<= 30 seconds on the REST
// endpoint) to Sarvam's `/speech-to-text` multipart API and returns the
// transcript. `transcribeFile(path, opts)` is the file-path convenience used
// by the `lyceum transcribe` CLI.
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

export const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
export const DEFAULT_STT_MODEL = "saaras:v4";
export const DEFAULT_STT_MODE = "transcribe";
/** REST API limit: clips longer than 30 seconds need the Batch API. */
export const MAX_STT_SECONDS = 30;

export type TranscriptionMode = "transcribe" | "translate" | "verbatim" | "translit" | "codemix";

export interface TranscriptionOptions {
  /** Defaults to SARVAM_API_KEY. */
  apiKey?: string;
  /** Defaults to SARVAM_STT_MODEL or `saaras:v4`. */
  model?: string;
  /** Defaults to SARVAM_STT_MODE or `transcribe`. */
  mode?: TranscriptionMode | string;
  /** BCP-47 code; omitted -> Saaras auto-detects (and returns language_probability). */
  languageCode?: string;
  /** Optional domain terms to bias recognition (saaras:v4 only). */
  keyterms?: string[];
  /** Override the endpoint (tests / proxies). */
  baseUrl?: string;
  timeoutMs?: number;
  /** Multipart file metadata; inferred for transcribeFile(). */
  filename?: string;
  mimeType?: string;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

export interface TranscriptionResult {
  transcript: string;
  languageCode?: string;
  languageProbability?: number;
  requestId?: string;
}

const MIME_BY_EXT: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".aiff": "audio/aiff",
  ".aif": "audio/aiff",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".webm": "audio/webm",
  ".amr": "audio/amr",
  ".wma": "audio/x-ms-wma",
  ".pcm": "application/octet-stream",
};

/** Guess the multipart MIME type from a file name. */
export function audioMimeType(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  return MIME_BY_EXT[filename.slice(dot).toLowerCase()] ?? "application/octet-stream";
}

function defaultApiKey(): string | undefined {
  const key = process.env.SARVAM_API_KEY?.trim();
  return key || undefined;
}

function resolveModel(opts: TranscriptionOptions): string {
  return opts.model?.trim() || process.env.SARVAM_STT_MODEL?.trim() || DEFAULT_STT_MODEL;
}

function resolveMode(opts: TranscriptionOptions): string {
  return opts.mode?.trim() || process.env.SARVAM_STT_MODE?.trim() || DEFAULT_STT_MODE;
}

function resolveLanguage(opts: TranscriptionOptions): string | undefined {
  return opts.languageCode?.trim() || process.env.SARVAM_STT_LANGUAGE?.trim() || undefined;
}

/** Transcribe one audio clip (<= 30 seconds) via Sarvam Saaras. */
export async function transcribeAudio(
  audio: Uint8Array,
  opts: TranscriptionOptions = {},
): Promise<TranscriptionResult> {
  if (!audio.byteLength) throw new Error("transcribe: audio is empty");
  const apiKey = opts.apiKey?.trim() || defaultApiKey();
  if (!apiKey) {
    throw new Error("Sarvam STT needs SARVAM_API_KEY (set it in the environment or pass apiKey)");
  }

  const filename = opts.filename?.trim() || "audio.wav";
  const mimeType = opts.mimeType?.split(";", 1)[0]?.trim() || audioMimeType(filename);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), filename);
  form.append("model", resolveModel(opts));
  const mode = resolveMode(opts);
  if (mode) form.append("mode", mode);
  const languageCode = resolveLanguage(opts);
  if (languageCode) form.append("language_code", languageCode);
  // Saaras requires one JSON array, but rejects separators inside individual terms.
  const keyterms = opts.keyterms?.map(term => term.trim()).filter(term => term && !/[,;]/.test(term));
  if (keyterms?.length) form.append("keyterms", JSON.stringify(keyterms));

  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1_000, opts.timeoutMs ?? 60_000);
  const res = await fetchImpl(opts.baseUrl ?? SARVAM_STT_URL, {
    method: "POST",
    headers: { "api-subscription-key": apiKey },
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });

  const raw = await res.text();
  if (!res.ok) {
    let detail = raw.slice(0, 500);
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string }; detail?: string };
      if (parsed.error?.message) detail = parsed.error.message;
      else if (parsed.detail) detail = parsed.detail;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(`Sarvam STT HTTP ${res.status}: ${detail || res.statusText}`);
  }

  let payload: {
    request_id?: unknown;
    transcript?: unknown;
    language_code?: unknown;
    language_probability?: unknown;
  };
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    throw new Error("Sarvam STT returned invalid JSON");
  }
  if (typeof payload.transcript !== "string") {
    throw new Error("Sarvam STT returned no transcript");
  }
  return {
    transcript: payload.transcript.trim(),
    languageCode: typeof payload.language_code === "string" ? payload.language_code : undefined,
    languageProbability:
      typeof payload.language_probability === "number" ? payload.language_probability : undefined,
    requestId: typeof payload.request_id === "string" ? payload.request_id : undefined,
  };
}

/** Read an audio file and transcribe it via Sarvam Saaras. */
export async function transcribeFile(
  path: string,
  opts: TranscriptionOptions = {},
): Promise<TranscriptionResult> {
  const audio = await readFile(path);
  const filename = opts.filename?.trim() || basename(path);
  return transcribeAudio(audio, {
    ...opts,
    filename,
    mimeType: opts.mimeType?.split(";", 1)[0]?.trim() || audioMimeType(filename),
  });
}
