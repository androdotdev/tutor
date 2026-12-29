import type { Language } from "./languages";
import type { HistoryTurn } from "./tutor";

export interface ModuleInfo {
  id: string;
  title: string;
}

export interface ModuleNotes {
  id: string;
  title: string;
  markdown: string;
}

export interface ModuleExercise {
  id: string;
  exercise: string;
  tests: string;
}

export interface NotesTranslation {
  partial: boolean;
  moduleId: string;
  language: Language;
  markdown: string;
}

export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "audio"; url: string }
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

export async function fetchExercise(id: string): Promise<ModuleExercise> {
  const r = await fetch(`/api/modules/${encodeURIComponent(id)}/exercise`);
  if (!r.ok) throw new Error(await errorText(r));
  return (await r.json()) as ModuleExercise;
}

export async function fetchNotesTranslation(id: string, language: Language): Promise<NotesTranslation> {
  const r = await paidRequest("/api/translate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ moduleId: id, language }),
  });
  if (!r.ok) throw new Error(await errorText(r));
  return (await r.json()) as NotesTranslation;
}

export interface TranscriptionMeta {
  transcript: string;
  languageCode?: string;
  languageProbability?: number;
  keytermsCount?: number;
}

export async function transcribeClip(
  blob: Blob,
  language?: Language,
  moduleId?: string,
): Promise<TranscriptionMeta> {
  const params = new URLSearchParams();
  if (language) params.set("language", language);
  if (moduleId) params.set("id", moduleId);
  const query = params.toString();
  const r = await paidRequest(query ? `/api/stt?${query}` : "/api/stt", {
    method: "POST",
    headers: { "content-type": blob.type || "audio/webm" },
    body: blob,
  });
  if (!r.ok) throw new Error(await errorText(r));
  const transcript = await r.text();
  const languageCode = r.headers.get("x-sarvam-language") ?? undefined;
  const rawConf = r.headers.get("x-sarvam-confidence");
  const parsedConf = rawConf !== null ? Number(rawConf) : NaN;
  const rawTerms = r.headers.get("x-sarvam-keyterms");
  const parsedTerms = rawTerms !== null ? Number(rawTerms) : NaN;
  return {
    transcript,
    languageCode,
    languageProbability: Number.isFinite(parsedConf) ? parsedConf : undefined,
    keytermsCount: Number.isFinite(parsedTerms) && parsedTerms > 0 ? parsedTerms : undefined,
  };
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
  sharedCode?: string;
  moduleId: string;
  text: string;
  say: boolean;
  language?: Language;
  history?: HistoryTurn[];
}

export async function streamChat(
  request: ChatRequest,
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  return streamPaid("/api/chat", request, onEvent);
}

export interface SpeakRequest {
  id: string;
  text: string;
  language?: Language;
}

export async function streamSpeak(
  request: SpeakRequest,
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  return streamPaid("/api/speak", request, onEvent);
}

async function streamPaid(url: string, request: ChatRequest | SpeakRequest, onEvent: (event: ChatEvent) => void) {
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
    if (!r.ok || !r.body) throw new Error(await errorText(r));
    for await (const event of readNdjson<ChatEvent>(r.body)) onEvent(event);
  } finally {
    // Refunds settle before the stream closes, after the initial headers.
    window.dispatchEvent(new Event("lyceum:usage"));
  }
}

async function paidRequest(url: string, init: RequestInit) {
  try {
    return await fetch(url, init);
  } finally {
    // Paid endpoints reserve their quota before sending response headers.
    window.dispatchEvent(new Event("lyceum:usage"));
  }
}
