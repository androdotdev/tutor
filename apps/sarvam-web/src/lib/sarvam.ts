import { markdownToSpeech, splitText, textToSpeech } from "../generated/speak";
import { transcribeAudio } from "../generated/transcribe";
import { languages, type Language } from "./languages";
import { clampTtsText } from "./limits";

export const SARVAM_CHAT_URL = "https://api.sarvam.ai/v2/chat/completions";
export const SARVAM_CHAT_MODEL = "sarvam-105b";
export const SARVAM_TTS_MODEL = "bulbul:v4-flash";
export const SARVAM_STT_MODEL = "saaras:v4";

export interface ChatTurn {
  role: "system" | "user" | "assistant";
  content: string;
}

export function sarvamKey(): string {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) throw new Error("SARVAM_API_KEY is not configured on this deployment");
  return key;
}

/** Stream only `delta.content` from Sarvam 105B; ignore `reasoning_content` deltas. */
export async function* streamSarvamChat(
  messages: ChatTurn[],
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const res = await fetch(SARVAM_CHAT_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${sarvamKey()}`,
      "content-type": "application/json",
    },
    // Reasoning shares the 512-token budget. On v2, null still enables it.
    body: JSON.stringify({
      model: SARVAM_CHAT_MODEL, messages, reasoning_effort: "none", max_tokens: 512, stream: true,
    }),
    signal: signal ?? AbortSignal.timeout(32_000),
  });
  if (!res.ok || !res.body) {
    const detail = (await res.text().catch(() => "")).slice(0, 400);
    throw new Error(`Sarvam 105B HTTP ${res.status}: ${detail || res.statusText}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
          error?: { message?: string };
        };
        if (parsed.error?.message) throw new Error(`Sarvam 105B: ${parsed.error.message}`);
        const content = parsed.choices?.[0]?.delta?.content;
        if (content) yield content;
      } catch (err) {
        if (err instanceof SyntaxError) continue;
        throw err;
      }
    }
  }
}

export async function transcribeClip(
  audio: Uint8Array,
  mimeType: string,
  language: Language | undefined,
  keyterms: string[],
) {
  const pref = language ? languages[language] : undefined;
  return transcribeAudio(audio, {
    apiKey: sarvamKey(),
    timeoutMs: 18_000,
    model: SARVAM_STT_MODEL,
    mode: pref?.mode ?? "codemix",
    languageCode: pref?.code,
    keyterms,
    mimeType,
    filename: "clip.webm",
  });
}

/** Synthesize one capped reply into base64 audio data URLs for Bulbul playback. */
export async function synthesizeReply(text: string, language: Language | undefined, maxChars: number) {
  const clean = clampTtsText(markdownToSpeech(text), Math.min(maxChars, 500));
  const chunks = splitText(clean, 900);
  const out: string[] = [];
  for (const chunk of chunks) {
    const audio = await textToSpeech(chunk, {
      apiKey: sarvamKey(),
      timeoutMs: 18_000,
      model: SARVAM_TTS_MODEL,
      languageCode: language ? languages[language].code : "en-IN",
      outputAudioCodec: "mp3",
    });
    out.push(`data:${audio.mimeType};base64,${audio.audio.toString("base64")}`);
  }
  return out;
}
