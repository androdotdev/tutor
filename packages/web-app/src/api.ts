import type { Language } from "../../shared/src/languages";
export interface ModuleInfo {
  id: string;
  title: string;
}

export interface ModuleNotes {
  id: string;
  title: string;
  markdown: string;
}

export interface HistoryTurn {
  who: "user" | "assistant";
  text: string;
  ts: number;
}

export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "audio"; url: string; mimeType: string }
  | { type: "voice-error"; message: string }
  | { type: "error"; message: string }
  | { type: "done" };

async function errorText(r: Response): Promise<string> {
  const text = (await r.text().catch(() => "")).trim();
  return text || `HTTP ${r.status}`;
}

export async function fetchModules(): Promise<ModuleInfo[]> {
  const r = await fetch("/api/modules");
  if (!r.ok) throw new Error(await errorText(r));
  return (await r.json()) as ModuleInfo[];
}

export async function fetchNotes(id: string): Promise<ModuleNotes> {
  const r = await fetch(`/api/modules/${encodeURIComponent(id)}/notes`);
  if (!r.ok) throw new Error(await errorText(r));
  return (await r.json()) as ModuleNotes;
}

export async function fetchHistory(id: string): Promise<HistoryTurn[]> {
  const r = await fetch(`/api/modules/${encodeURIComponent(id)}/history`);
  if (!r.ok) throw new Error(await errorText(r));
  return (await r.json()) as HistoryTurn[];
}

export async function transcribeClip(blob: Blob, language?: Language): Promise<string> {
  const r = await fetch(language ? `/api/stt?language=${language}` : "/api/stt", {
    method: "POST",
    headers: { "content-type": blob.type || "audio/webm" },
    body: blob,
  });
  if (!r.ok) throw new Error(await errorText(r));
  return await r.text();
}

/** Parse newline-delimited JSON from a streaming response body. */
export async function* readNdjson<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  const parse = (line: string): T | null => {
    const trimmed = line.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return null;
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const event = parse(line);
      if (event !== null) yield event;
    }
  }
  buf += decoder.decode();
  const tail = parse(buf);
  if (tail !== null) yield tail;
}

export interface ChatRequest {
  id: string;
  text: string;
  say: boolean;
  languageCode?: string;
  language?: Language;
}

export async function streamChat(
  request: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (!r.ok || !r.body) throw new Error(await errorText(r));
  for await (const event of readNdjson<ChatEvent>(r.body)) onEvent(event);
}

export interface SpeakRequest {
  id: string;
  text: string;
  languageCode?: string;
  language?: Language;
}

/** Synthesize speech on demand (for history messages or replaying without an existing clip). */
export async function streamSpeak(
  request: SpeakRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const r = await fetch("/api/speak", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (!r.ok || !r.body) throw new Error(await errorText(r));
  for await (const event of readNdjson<ChatEvent>(r.body)) onEvent(event);
}
