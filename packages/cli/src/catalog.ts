import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PROVIDER_CONFIG } from "@tutor/llms";
import { configDir } from "./config";
import snapshot from "./models.generated.json";

type Entry = { baseUrl: string; models: string[] };
type Catalog = Record<string, Entry>;
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const safeId = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]*$/.test(id);

// Only accept metadata understood by our chat-completions transport. Never
// execute catalog packages, read named environment variables or import headers.
export function parseCatalog(raw: unknown): Catalog {
  const out: Catalog = Object.create(null);
  if (!record(raw)) return out;
  for (const [id, p] of Object.entries(raw)) {
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || id === "sarvam" || id === "ollama") continue;
    if (!record(p) || !record(p.models)) continue;
    const preset = id === "openai" || id === "openrouter" ? DEFAULT_PROVIDER_CONFIG[id] : undefined;
    if (!preset && p.npm !== "@ai-sdk/openai-compatible") continue;
    const api = preset?.baseUrl ?? p.api;
    if (typeof api !== "string" || !/^https:\/\/[a-z0-9.-]+(?:\/[\w.~-]*)*$/i.test(api) || !URL.canParse(api)) continue;
    const models = Object.entries(p.models).filter(([key, m]) =>
      safeId(key) && record(m) && m.tool_call === true && m.status !== "deprecated" &&
      record(m.modalities) && Array.isArray(m.modalities.input) && m.modalities.input.includes("text") &&
      Array.isArray(m.modalities.output) && m.modalities.output.includes("text") &&
      (!record(m.provider) || !m.provider.npm || m.provider.npm === "@ai-sdk/openai-compatible")
    ).map(([key]) => key).sort();
    if (models.length) out[id] = { baseUrl: api.replace(/\/+$/, ""), models };
  }
  return out;
}

export async function loadCatalog(refresh = false, warn: (message: string) => void = console.warn): Promise<Catalog> {
  const dir = configDir();
  const file = join(dir, "models.dev.json");
  let catalog: Catalog = { ...snapshot };
  let fresh = false;
  try {
    const cached = parseCatalog(JSON.parse(readFileSync(file, "utf8")));
    if (Object.keys(cached).length) {
      catalog = cached;
      fresh = Date.now() - statSync(file).mtimeMs < 24 * 3600_000;
    }
  } catch { /* cold start or corrupt cache */ }
  if (refresh || !fresh) {
    try {
      const response = await fetch("https://models.dev/api.json", { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error("catalog unavailable");
      const body = await response.text();
      const live = parseCatalog(JSON.parse(body));
      if (!Object.keys(live).length) throw new Error("empty catalog");
      catalog = live;
      mkdirSync(dir, { recursive: true });
      const temp = file + "." + process.pid;
      writeFileSync(temp, body, { mode: 0o600 });
      renameSync(temp, file);
    } catch {
      warn("Could not refresh models.dev cache. Using locally available models.");
    }
  }
  for (const [id, preset] of Object.entries(DEFAULT_PROVIDER_CONFIG)) {
    const models = catalog[id]?.models ?? [];
    catalog[id] = { baseUrl: preset.baseUrl, models: [preset.model, ...models.filter(m => m !== preset.model)] };
  }
  return catalog;
}
