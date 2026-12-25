// XDG user config for lyceum: ~/.config/lyceum/ (or $XDG_CONFIG_HOME/lyceum).
//
//   config.json      { provider: { apiKey, baseUrl, model }, voice: { apiKey, model, speaker, languageCode, sttModel, sttLanguageCode, sttMode } }
//   system-prompt.md coaching instructions appended to the teaching policy
//   skills/*.md      skills the tutor can load on demand (lazy: names only
//                    until get_skill is called; see list_skills/get_skill)
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isProviderName, type ProviderConfig } from "@tutor/llms";
import type { SpeechOptions, TranscriptionOptions } from "@tutor/voice";

export interface VoiceConfig {
  apiKey?: string;
  model?: string;
  speaker?: string;
  languageCode?: string;
  /** Sarvam Saaras STT model (default saaras:v4). */
  sttModel?: string;
  /** Sarvam Saaras BCP-47 language code (omitted -> auto-detect). */
  sttLanguageCode?: string;
  /** Sarvam Saaras mode (transcribe/translate/verbatim/translit/codemix). */
  sttMode?: string;
}

export interface UserConfig {
  dir: string;
  provider: ProviderConfig;
  voice: VoiceConfig;
  systemPrompt?: string;
  skillsDir: string;
}

/** Voice options for speak(): env vars win over config.json, key by key. */
export function resolveVoiceOptions(config: UserConfig): SpeechOptions {
  return {
    apiKey: process.env.SARVAM_API_KEY?.trim() || config.voice.apiKey,
    model: process.env.SARVAM_TTS_MODEL?.trim() || config.voice.model,
    speaker: process.env.SARVAM_TTS_SPEAKER?.trim() || config.voice.speaker,
    languageCode: process.env.SARVAM_TTS_LANGUAGE?.trim() || config.voice.languageCode,
  };
}

/** Speech-to-text options for transcribeAudio(): env vars win over config.json, key by key. */
export function resolveTranscribeOptions(config: UserConfig): TranscriptionOptions {
  return {
    apiKey: process.env.SARVAM_API_KEY?.trim() || config.voice.apiKey,
    model: process.env.SARVAM_STT_MODEL?.trim() || config.voice.sttModel,
    mode: process.env.SARVAM_STT_MODE?.trim() || config.voice.sttMode,
    languageCode: process.env.SARVAM_STT_LANGUAGE?.trim() || config.voice.sttLanguageCode,
  };
}

/** Cap for the user's coaching prompt (`system-prompt.md`). */
const MAX_PROMPT = 8_000;

/** XDG config home for lyceum: $XDG_CONFIG_HOME/lyceum, else ~/.config/lyceum. */
export function configDir(): string {
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(base, "lyceum");
}

/** XDG state home for lyceum: $XDG_STATE_HOME/lyceum, else ~/.local/state/lyceum. */
export function stateDir(): string {
  const base = process.env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "lyceum");
}

/** Log file for `lyceum run` chat sessions — `$XDG_STATE_HOME/lyceum/logs/chat.log`. */
export function chatLogPath(): string {
  return join(stateDir(), "logs", "chat.log");
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function optionalString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

/** Load the user config; missing/broken files yield empty config, never throw. */
export function loadUserConfig(): UserConfig {
  const dir = configDir();

  const provider: ProviderConfig = {};
  const voice: VoiceConfig = {};
  try {
    const raw = readFileSync(join(dir, "config.json"), "utf8");
    const data: unknown = JSON.parse(raw);
    if (isRecord(data) && isRecord(data.provider)) {
      if (isProviderName(data.provider.name)) provider.name = data.provider.name;
      provider.apiKey = optionalString(data.provider.apiKey);
      provider.baseUrl = optionalString(data.provider.baseUrl);
      provider.model = optionalString(data.provider.model);
    }
    if (isRecord(data) && isRecord(data.voice)) {
      voice.apiKey = optionalString(data.voice.apiKey);
      voice.model = optionalString(data.voice.model);
      voice.speaker = optionalString(data.voice.speaker);
      voice.languageCode = optionalString(data.voice.languageCode);
      voice.sttModel = optionalString(data.voice.sttModel);
      voice.sttLanguageCode = optionalString(data.voice.sttLanguageCode);
      voice.sttMode = optionalString(data.voice.sttMode);
    }
  } catch {
    // No config.json or invalid JSON: fall through with defaults.
  }

  let systemPrompt: string | undefined;
  try {
    const filePrompt = readFileSync(join(dir, "system-prompt.md"), "utf8").trim();
    if (filePrompt) systemPrompt = filePrompt;
  } catch {
    /* no system-prompt.md */
  }
  if (systemPrompt && systemPrompt.length > MAX_PROMPT) {
    systemPrompt = `${systemPrompt.slice(0, MAX_PROMPT)}\n…(truncated)`;
  }

  return { dir, provider, voice, systemPrompt, skillsDir: join(dir, "skills") };
}
