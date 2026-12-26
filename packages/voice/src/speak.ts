// Sarvam AI text-to-speech (Bulbul) wrapper.
//
// `speak(text)` is standalone: it calls the Sarvam REST API, decodes the
// base64 audio, and plays it with whatever audio player the OS provides
// (ffplay/mpv/paplay/pw-play/aplay on Linux, afplay on macOS). Long tutor
// replies are split into sentence-sized chunks (the API caps `text` at 2500
// characters) and played in order.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech";
/** Sarvam's documented per-request text limit, with a little headroom. */
export const MAX_TTS_CHARS = 2_000;
export const MAX_API_CHARS = 2_500;
export const DEFAULT_LANGUAGE = "en-IN";

export interface SpeechOptions {
  /** Defaults to SARVAM_API_KEY. */
  apiKey?: string;
  /** Defaults to SARVAM_TTS_MODEL (omitted -> API default `bulbul:v3`). */
  model?: string;
  /** Defaults to SARVAM_TTS_SPEAKER (omitted -> model's default speaker). */
  speaker?: string;
  /** BCP-47 Indic/English code; defaults to SARVAM_TTS_LANGUAGE or `en-IN`. */
  languageCode?: string;
  pace?: number;
  pitch?: number;
  loudness?: number;
  temperature?: number;
  speechSampleRate?: number;
  /** wav (default), mp3, opus, ... */
  outputAudioCodec?: string;
  /** Override the endpoint (tests / proxies). */
  baseUrl?: string;
  timeoutMs?: number;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

export interface SpeechAudio {
  audio: Buffer;
  mimeType: string;
  requestId?: string;
}

export interface SpeakOptions extends SpeechOptions {
  /** Play the synthesized audio (default true). */
  play?: boolean;
  /** Injectable player for tests; defaults to the OS audio player. */
  playAudio?: (audio: Buffer, mimeType: string) => Promise<void>;
}

const MIME_BY_CODEC: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  opus: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  linear16: "audio/wav",
  mulaw: "audio/wav",
  alaw: "audio/wav",
};

function defaultApiKey(): string | undefined {
  const key = process.env.SARVAM_API_KEY?.trim();
  return key || undefined;
}

function resolveLanguage(opts: SpeechOptions): string {
  return opts.languageCode?.trim() || process.env.SARVAM_TTS_LANGUAGE?.trim() || DEFAULT_LANGUAGE;
}

/**
 * Split text into chunks that fit one TTS request. Prefers paragraph/sentence
 * boundaries; a single oversized run is hard-sliced. Empty input yields [].
 */
export function splitText(text: string, limit = MAX_TTS_CHARS): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const max = Math.max(1, Math.min(limit, MAX_API_CHARS));
  if (clean.length <= max) return [clean];

  // Break on paragraph breaks, sentence punctuation (including Devanagari
  // danda), and whitespace, keeping the delimiter with the preceding chunk.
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
      for (let i = 0; i < piece.length; i += max) {
        const slice = piece.slice(i, i + max).trim();
        if (slice) chunks.push(slice);
      }
      continue;
    }
    const next = current ? `${current} ${piece}` : piece;
    if (next.length > max) {
      flush();
      current = piece;
    } else {
      current = next;
    }
  }
  flush();
  return chunks;
}

/** Synthesize one chunk (<= 2500 chars) via Sarvam Bulbul TTS. */
export async function textToSpeech(text: string, opts: SpeechOptions = {}): Promise<SpeechAudio> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("speak: text is empty");
  if (trimmed.length > MAX_API_CHARS) {
    throw new Error(`speak: text is ${trimmed.length} chars (Sarvam limit ${MAX_API_CHARS}); split it first`);
  }
  const apiKey = opts.apiKey?.trim() || defaultApiKey();
  if (!apiKey) {
    throw new Error("Sarvam TTS needs SARVAM_API_KEY (set it in the environment or pass apiKey)");
  }

  const body: Record<string, unknown> = {
    text: trimmed,
    language_code: resolveLanguage(opts),
  };
  const model = opts.model?.trim() || process.env.SARVAM_TTS_MODEL?.trim();
  const speaker = opts.speaker?.trim() || process.env.SARVAM_TTS_SPEAKER?.trim();
  if (model) body.model = model;
  if (speaker) body.speaker = speaker;
  if (opts.pace !== undefined) body.pace = opts.pace;
  if (opts.pitch !== undefined) body.pitch = opts.pitch;
  if (opts.loudness !== undefined) body.loudness = opts.loudness;
  if (opts.temperature !== undefined) body.temperature = opts.temperature;
  if (opts.speechSampleRate !== undefined) body.speech_sample_rate = opts.speechSampleRate;
  if (opts.outputAudioCodec) body.output_audio_codec = opts.outputAudioCodec;

  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1_000, opts.timeoutMs ?? 60_000);
  const res = await fetchImpl(opts.baseUrl ?? SARVAM_TTS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "api-subscription-key": apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const raw = await res.text();
  if (!res.ok) {
    let detail = raw.slice(0, 500);
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string; code?: string } };
      if (parsed.error?.message) detail = parsed.error.message;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(`Sarvam TTS HTTP ${res.status}: ${detail || res.statusText}`);
  }

  let payload: { request_id?: unknown; audios?: unknown };
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    throw new Error("Sarvam TTS returned invalid JSON");
  }
  const audios = Array.isArray(payload.audios) ? payload.audios.filter((a): a is string => typeof a === "string") : [];
  if (!audios.length || !audios.join("")) {
    throw new Error("Sarvam TTS returned no audio");
  }
  const codec = (opts.outputAudioCodec ?? "wav").toLowerCase();
  return {
    audio: Buffer.from(audios.join(""), "base64"),
    mimeType: MIME_BY_CODEC[codec] ?? "application/octet-stream",
    requestId: typeof payload.request_id === "string" ? payload.request_id : undefined,
  };
}

interface Player {
  command: string;
  args: (file: string) => string[];
}

function playerCandidates(): Player[] {
  if (process.platform === "darwin") {
    return [{ command: "afplay", args: (file) => [file] }];
  }
  if (process.platform === "win32") {
    return [
      {
        command: "powershell",
        args: (file) => [
          "-NoProfile",
          "-Command",
          `(New-Object Media.SoundPlayer '${file.replace(/'/g, "''")}').PlaySync()`,
        ],
      },
    ];
  }
  return [
    { command: "ffplay", args: (file) => ["-nodisp", "-autoexit", "-loglevel", "quiet", file] },
    { command: "mpv", args: (file) => ["--no-video", "--really-quiet", file] },
    { command: "paplay", args: (file) => [file] },
    { command: "pw-play", args: (file) => [file] },
    { command: "aplay", args: (file) => ["-q", file] },
  ];
}

function runPlayer(player: Player, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(player.command, player.args(file), { stdio: "ignore" });
    let settled = false;
    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };
    child.on("error", (err) => done(err));
    child.on("close", (code) => {
      if (code === 0) done();
      else done(new Error(`${player.command} exited with code ${code ?? -1}`));
    });
  });
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  if (mimeType.includes("ogg") || mimeType.includes("opus")) return "ogg";
  if (mimeType.includes("flac")) return "flac";
  if (mimeType.includes("aac")) return "aac";
  return "wav";
}

/** Default playback: write a temp file and play it with an OS player. */
export async function playAudioBuffer(audio: Buffer, mimeType: string): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "lyceum-voice-"));
  const file = join(dir, `reply.${extensionFor(mimeType)}`);
  try {
    await writeFile(file, audio);
    let lastError: Error | null = null;
    for (const player of playerCandidates()) {
      try {
        await runPlayer(player, file);
        return;
      } catch (err) {
        // Missing binary or player failure: try the next candidate.
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw new Error(
      `could not play audio${lastError ? ` (${lastError.message})` : ""}: install ffplay, mpv, paplay, pw-play, or aplay`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Convert tutor Markdown to plain text for TTS: formatting markers
 * (`**bold**`, backticks, headings, links, code fences) must never be read
 * aloud as "star star" or "backtick". Code blocks become a short placeholder.
 */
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
  text = text.replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, "");
  text = text.replace(/(\*\*|__)(.*?)\1/g, "$2");
  text = text.replace(/(\*|_)([^*_\n]+)\1/g, "$2");
  text = text.replace(/[*`~#]+/g, " ");
  text = text.replace(/_/g, " ");
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .trim();
}

/**
 * Speak text aloud: chunk it, synthesize each chunk via Sarvam, and play it.
 * Returns the synthesized chunks (useful for callers/tests).
 */
export async function speak(text: string, opts: SpeakOptions = {}): Promise<SpeechAudio[]> {
  const chunks = splitText(markdownToSpeech(text));
  if (!chunks.length) return [];
  const play = opts.play !== false;
  const playAudio = opts.playAudio ?? playAudioBuffer;
  const results: SpeechAudio[] = [];
  for (const chunk of chunks) {
    const result = await textToSpeech(chunk, opts);
    results.push(result);
    if (play) await playAudio(result.audio, result.mimeType);
  }
  return results;
}
