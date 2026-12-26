import { streamSimple as openaiCompletionsStream } from "@earendil-works/pi-ai/api/openai-completions";
import {
  createAssistantMessageEventStream,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
  type Usage,
} from "@earendil-works/pi-ai";

export interface ProviderSelection {
  provider: "openai" | "ollama";
  modelId: string;
  baseUrl: string;
  apiKey?: string;
  label: string;
}

const ENV = (k: string) => process.env[k] ?? undefined;

/** Built-in provider defaults: user config overrides them, env vars override both. */
export const DEFAULT_PROVIDER_CONFIG = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openrouter/free" },
  ollama: { baseUrl: "http://localhost:11434/v1", model: "llama3.2" },
} as const;

export type ProviderName = string;

export function isProviderName(value: unknown): value is ProviderName {
  return typeof value === "string" && /^[a-z0-9][a-z0-9._-]*$/.test(value);
}

/** Values from the user's XDG config file; env vars take precedence per key. */
export interface ProviderConfig {
  name?: ProviderName;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

/** Resolve chat independently of Sarvam voice credentials. */
export function resolveProvider(config?: ProviderConfig): ProviderSelection | null {
  const envKey = ENV("OPENAI_API_KEY")?.trim();
  const routerKey = ENV("OPENROUTER_API_KEY")?.trim();
  const openaiKey = envKey || routerKey || config?.apiKey?.trim();
  const model = ENV("TUTOR_MODEL")?.trim();
  const override = ENV("TUTOR_PROVIDER") === "sarvam" && model === "sarvam-105b" ? undefined : model;
  if (openaiKey) {
    const inferred = (!envKey && !!routerKey) || openaiKey.startsWith("sk-or-") ? "openrouter" : "openai";
    const name = envKey || routerKey ? inferred : config?.name ?? inferred;
    const defaults = name === "openai" || name === "openrouter" ? DEFAULT_PROVIDER_CONFIG[name] : undefined;
    // Never forward a new credential to the endpoint saved with a different key.
    const saved = (config?.apiKey && config.apiKey !== openaiKey) ||
      (config?.name && config.name !== name) ? undefined : config;
    const baseUrl = ENV("OPENAI_BASE_URL")?.trim() || saved?.baseUrl || defaults?.baseUrl;
    const modelId = override || saved?.model || defaults?.model;
    if (!baseUrl || !modelId) return null;
    return {
      provider: "openai",
      modelId,
      baseUrl: baseUrl.replace(/\/+$/, ""),
      label: name,
      apiKey: openaiKey,
    };
  }
  // A config baseUrl without an apiKey is treated as a local/unauth endpoint.
  const ollama = ENV("OLLAMA_HOST") ?? config?.baseUrl ??
    (config?.name === "ollama" ? DEFAULT_PROVIDER_CONFIG.ollama.baseUrl : undefined);
  if (ollama) {
    const host = ollama.replace(/\/+$/, "");
    return {
      provider: "ollama",
      modelId: override || config?.model || DEFAULT_PROVIDER_CONFIG.ollama.model,
      baseUrl: /\/v1$/.test(host) ? host : `${host}/v1`,
      label: "ollama",
    };
  }
  return null;
}

/**
 * pi `Model` for an OpenAI-compatible completions endpoint (OpenAI, OpenRouter,
 * Ollama `/v1`, ...). `provider` doubles as the pi ProviderId; OpenAI-compat
 * auto-detection keys off `baseUrl`, not the provider id.
 */
export function buildModel(sel: ProviderSelection): Model<"openai-completions"> {
  return {
    id: sel.modelId,
    name: sel.modelId,
    api: "openai-completions",
    provider: sel.provider,
    baseUrl: sel.baseUrl,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 4_096,
    ...(sel.label === "sarvam" && {
      compat: { maxTokensField: "max_tokens" as const, supportsStore: false, supportsDeveloperRole: false },
    }),
  };
}

const EMPTY_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

/** Encode a synchronous stream setup failure as an error stream (StreamFn must not throw). */
function errorStream(error: Error, sel: ProviderSelection): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  const message: AssistantMessage = {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider: sel.provider,
    model: sel.modelId,
    usage: EMPTY_USAGE,
    stopReason: "error",
    errorMessage: error.message,
    timestamp: Date.now(),
  };
  stream.push({ type: "error", reason: "error", error: message });
  stream.end();
  return stream;
}

/**
 * Stream function for the pi agent loop (its `streamFn` slot): the raw
 * openai-completions stream with the provider's apiKey injected and a
 * per-request timeout. One stream covers a whole stage's generation, so a
 * long outline can legitimately take minutes; 60s was aborting mid-stream.
 */
export function buildStreamFn(
  sel: ProviderSelection,
): (model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions) => AssistantMessageEventStream {
  const timeoutMs = Math.max(1_000, Number(process.env.TUTOR_REQUEST_TIMEOUT_MS ?? 300_000) || 300_000);
  return (model, context, options) => {
    const signal = options?.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    let raw: AssistantMessageEventStream;
    try {
      raw = openaiCompletionsStream(model as Model<"openai-completions">, context, {
        ...options,
        apiKey: sel.apiKey ?? "unused",
        signal,
      });
    } catch (err) {
      return errorStream(enrichStreamError(err, sel), sel);
    }
    // Preserve the stream's extra surface (e.g. `.result()`) by proxying and binding
    // methods to the target (pi's event stream uses private fields), while wrapping the
    // async iteration to enrich provider errors with endpoint context.
    const wrapped = new Proxy(raw as object, {
      get(target, prop) {
        if (prop === Symbol.asyncIterator) {
          return async function* () {
            try {
              for await (const ev of raw) {
                if (ev.type === "error" && ev.error.errorMessage) {
                  ev.error.errorMessage = enrichStreamError(new Error(ev.error.errorMessage), sel).message;
                }
                yield ev;
              }
            } catch (err) {
              throw enrichStreamError(err, sel);
            }
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as AssistantMessageEventStream;
    return wrapped;
  };
}

function enrichStreamError(err: unknown, sel: ProviderSelection): Error {
  const base = err instanceof Error ? err : new Error(String(err));
  const anyErr = base as unknown as Record<string, unknown>;
  const cause = (anyErr.cause as Record<string, unknown> | undefined) ?? anyErr;
  const status =
    (cause["status"] as number | undefined) ??
    (cause["statusCode"] as number | undefined) ??
    (anyErr["status"] as number | undefined) ??
    (anyErr["statusCode"] as number | undefined);
  const rawBody = (cause["body"] as unknown) ?? (cause["responseBody"] as unknown) ?? (anyErr["body"] as unknown);
  let snippet = "";
  if (typeof rawBody === "string" && rawBody.trim()) snippet = rawBody.trim().slice(0, 1400);
  else if (rawBody != null) {
    try {
      snippet = JSON.stringify(rawBody).slice(0, 1400);
    } catch {
      snippet = String(rawBody).slice(0, 1400);
    }
  } else if (typeof (cause["responseText"] as unknown) === "string") {
    snippet = (cause["responseText"] as string).slice(0, 1400);
  }
  // Common pi-ai fetch errors embed the body in the message after a colon — surface it even when structured fields are absent.
  if (!snippet && typeof base.message === "string" && base.message.includes("{")) {
    const brace = base.message.indexOf("{");
    snippet = base.message.slice(brace).slice(0, 1400);
  }
  const requestId =
    (cause["requestId"] as string | undefined) ??
    ((cause["headers"] as Record<string, string> | undefined)?.["x-request-id"] as string | undefined) ??
    ((cause["headers"] as Record<string, string> | undefined)?.["x-requestId"] as string | undefined);
  const parts = [`${sel.label} ${sel.modelId} @ ${sel.baseUrl}`];
  if (status) parts.push(`HTTP ${status}`);
  if (snippet) parts.push(snippet);
  if (requestId) parts.push(`request-id ${requestId}`);
  // Timeout is already signalled via AbortSignal; keep its name for grep-ability.
  if (base.name === "TimeoutError" || base.name === "AbortError") parts.push(base.name);
  const msg = `${base.message} — ${parts.join(" · ")}`;
  const out = new Error(msg, { cause: base });
  (out as unknown as Record<string, unknown>)["status"] = status;
  return out;
}
