// `lyceum setup`: interactively write the user config to the XDG config dir
// (~/.config/lyceum/config.json, or $XDG_CONFIG_HOME/lyceum). Env vars still
// win over config at resolution time (see @tutor/llms resolveProvider) — setup
// only writes the file, it never sets env vars.
//
// Line input is a hand-rolled reader, NOT node:readline/promises: Bun's
// readline/promises `question()` hangs on the second call when stdin is a pipe
// (verified 2026-08-06), which breaks scripted/CI setup. The manual reader
// handles both TTY (line-buffered data events) and pipes (multi-line chunks
// land in one event — a backlog carries the surplus to the next question).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { DEFAULT_PROVIDER_CONFIG, type ProviderConfig, type ProviderSelection } from "@tutor/llms";
import { loadCatalog } from "./catalog";
import { configDir } from "./config";

export interface SetupResult {
  dir: string;
  /** Absolute path of the written config.json. */
  path: string;
}

interface ExistingConfig {
  provider?: ProviderConfig;
  profiles?: ProviderConfig[];
  voice?: {
    apiKey?: string;
    model?: string;
    speaker?: string;
    languageCode?: string;
    sttModel?: string;
    sttLanguageCode?: string;
    sttMode?: string;
  };
}

/** Bytes read but not yet consumed by a question (a pipe can deliver several lines at once). */
let backlog = "";

/** Read one line from stdin; never hangs on EOF when backlog is empty. */
function readLine(): Promise<string> {
  return new Promise((resolve, reject) => {
    const take = (): boolean => {
      const nl = backlog.indexOf("\n");
      if (nl < 0) return false;
      const line = backlog.slice(0, nl).replace(/\r$/, "");
      backlog = backlog.slice(nl + 1);
      resolve(line);
      return true;
    };
    if (take()) return;

    const onData = (chunk: Buffer): void => {
      backlog += chunk.toString("utf8");
      if (take()) {
        stdin.off("data", onData);
        stdin.off("end", onEnd);
        stdin.off("error", onError);
      }
    };
    const onEnd = (): void => {
      stdin.off("data", onData);
      stdin.off("error", onError);
      // Trailing input without a newline is still an answer.
      if (backlog) {
        const line = backlog;
        backlog = "";
        resolve(line);
      } else {
        reject(new Error("stdin closed while waiting for input"));
      }
    };
    const onError = (err: Error): void => {
      stdin.off("data", onData);
      stdin.off("end", onEnd);
      reject(err);
    };
    stdin.on("data", onData);
    stdin.on("end", onEnd);
    stdin.on("error", onError);
  });
}

/** One prompt; empty answer keeps the current value (shown as the default). */
async function ask(label: string, current: string | undefined): Promise<string> {
  if (label.includes("API key")) {
    stdout.write(label + (current ? " [Enter to keep]" : "") + ": ");
    if (!stdin.isTTY) return (await readLine()).trim() || current || "";
    const reader = createInterface({ input: stdin, terminal: true });
    try {
      return (await reader.question("")).trim() || current || "";
    } finally {
      reader.close();
      stdout.write("\n");
    }
  }
  const hint = current ? ` [${current}]` : "";
  stdout.write(`${label}${hint}: `);
  const answer = (await readLine()).trim();
  return answer || current || "";
}

function loadExisting(): ExistingConfig {
  try {
    const raw = readFileSync(join(configDir(), "config.json"), "utf8");
    const data: unknown = JSON.parse(raw);
    if (typeof data === "object" && data !== null && !Array.isArray(data)) {
      return data as ExistingConfig;
    }
    throw new Error("Invalid Lyceum configuration");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error("Cannot read config.json. Check the file before saving provider settings.", { cause: error });
  }
}

/**
 * Prompt for apiKey / baseUrl / model / optional Sarvam key and write
 * config.json. Coaching prompts live in system-prompt.md and are never
 * duplicated into config.json.
 */
export async function runSetup(keyOnly = false, name?: string, modelId?: string): Promise<SetupResult> {
  const dir = configDir();
  const existing = loadExisting();
  const envKey = process.env.OPENAI_API_KEY;
  const envBase = process.env.OPENAI_BASE_URL;
  const envSarvam = process.env.SARVAM_API_KEY;

  stdout.write(`lyceum setup — writes ${dir}/config.json (env vars win over config)\n`);
  if (name) {
    const catalog = await loadCatalog();
    if (!Object.hasOwn(catalog, name)) throw new Error("Unknown or unsupported provider. Run lyceum models.");
    const { baseUrl, models } = catalog[name];
    const model = modelId ?? models[0];
    if (name !== "ollama" && !models.includes(model)) {
      throw new Error(`Unknown model. Run lyceum models ${name} to see available models.`);
    }
    stdout.write(`Selected ${name} · ${model} · ${baseUrl}\n`);
    // Pin routing alongside the key. A catalog refresh must never redirect saved credentials.
    const provider: ProviderConfig = { name, baseUrl, model };
    if (name !== "ollama") {
      provider.apiKey = await ask("API key", undefined);
      if (!provider.apiKey) throw new Error("An API key is required");
    }
    return saveConfig(dir, { ...existing, provider });
  }
  if (keyOnly) {
    const apiKey = await ask("API key", undefined);
    if (!apiKey) throw new Error("An OpenAI or OpenRouter API key is required");
    return saveConfig(dir, { ...existing, provider: { apiKey } });
  }
  const apiKey = await ask("API key", existing.provider?.apiKey ?? envKey);
  const baseUrl = await ask("Base URL", existing.provider?.baseUrl ?? envBase);
  const model = await ask("Model", existing.provider?.model);
  const sarvamKey = await ask(
    "Sarvam API key (optional, for Bulbul TTS + Saaras STT)",
    existing.voice?.apiKey ?? envSarvam,
  );

  const provider: Record<string, string> = {};
  if (existing.provider?.name && apiKey === (existing.provider.apiKey ?? "") && baseUrl === (existing.provider.baseUrl ?? "")) {
    provider.name = existing.provider.name;
  }
  if (apiKey) provider.apiKey = apiKey;
  if (baseUrl) provider.baseUrl = baseUrl;
  if (model) provider.model = model;

  const voice: Record<string, string> = {};
  if (sarvamKey) voice.apiKey = sarvamKey;
  if (existing.voice?.model) voice.model = existing.voice.model;
  if (existing.voice?.speaker) voice.speaker = existing.voice.speaker;
  if (existing.voice?.languageCode) voice.languageCode = existing.voice.languageCode;
  if (existing.voice?.sttModel) voice.sttModel = existing.voice.sttModel;
  if (existing.voice?.sttLanguageCode) voice.sttLanguageCode = existing.voice.sttLanguageCode;
  if (existing.voice?.sttMode) voice.sttMode = existing.voice.sttMode;

  const config: ExistingConfig = { ...existing, provider: undefined, voice: undefined };
  if (Object.keys(provider).length) config.provider = provider;
  if (Object.keys(voice).length) config.voice = voice;

  return saveConfig(dir, config);
}

// Older key-only profiles have no name or URL. Resolve their original defaults
// without consulting environment overrides or mutable catalog metadata.
function profileId(p: ProviderConfig): string {
  const name = p.name ?? (p.apiKey?.startsWith("sk-or-") ? "openrouter" : p.apiKey ? "openai" : "ollama");
  const preset = name === "openai" || name === "openrouter" || name === "ollama"
    ? DEFAULT_PROVIDER_CONFIG[name] : undefined;
  const url = (p.baseUrl ?? preset?.baseUrl ?? "").replace(/\/+$/, "");
  return JSON.stringify([name, url]);
}

function profiles(config: ExistingConfig): Map<string, ProviderConfig> {
  const entries = new Map<string, ProviderConfig>();
  for (const p of [...(config.profiles ?? []), config.provider]) {
    if (p) entries.set(profileId(p), p);
  }
  return entries;
}

export function savedProfile(name: string, baseUrl: string): ProviderConfig | undefined {
  return profiles(loadExisting()).get(profileId({ name, baseUrl }));
}

function saveConfig(dir: string, config: ExistingConfig): SetupResult {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "config.json");
  // Keep the active profile in its legacy slot and store other profiles once.
  const inactive = profiles(loadExisting());
  if (config.provider) inactive.delete(profileId(config.provider));
  config.profiles = inactive.size ? [...inactive.values()] : undefined;
  const temp = path + "." + crypto.randomUUID();
  writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
  return { dir, path };
}

/** Only persist a model change when the credential already belongs to the saved profile. */
export function saveChatSelection(p: ProviderSelection, connecting: boolean): boolean {
  const existing = loadExisting();
  if (!connecting && p.apiKey && existing.provider?.apiKey !== p.apiKey) return false;
  saveConfig(configDir(), { ...existing, provider: {
    name: p.label, model: p.modelId, baseUrl: p.baseUrl, apiKey: p.apiKey,
  } });
  return true;
}
