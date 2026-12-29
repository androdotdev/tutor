import type { Language } from "./languages";

export type TranslateLanguage = Exclude<Language, "English">;

export function canTranslate(language: Language | undefined | null): language is TranslateLanguage {
  return !!language && language !== "English";
}

interface TranslateSpec {
  target: string;
  mode: "code-mixed" | "modern-colloquial";
  script: "roman" | "fully-native";
}

const SPECS: Record<TranslateLanguage, TranslateSpec> = {
  Hinglish: { target: "hi-IN", mode: "code-mixed", script: "roman" },
  Hindi: { target: "hi-IN", mode: "modern-colloquial", script: "fully-native" },
  Tanglish: { target: "ta-IN", mode: "code-mixed", script: "roman" },
  Tamil: { target: "ta-IN", mode: "modern-colloquial", script: "fully-native" },
  Telugu: { target: "te-IN", mode: "code-mixed", script: "fully-native" },
  Bengali: { target: "bn-IN", mode: "code-mixed", script: "fully-native" },
  Marathi: { target: "mr-IN", mode: "code-mixed", script: "fully-native" },
  Kannada: { target: "kn-IN", mode: "code-mixed", script: "fully-native" },
};

export const SARVAM_TRANSLATE_URL = "https://api.sarvam.ai/translate";
export const SARVAM_TRANSLATE_MODEL = "mayura:v1";

// Mayura's documented input limit is 1,000 characters; leave room for
// placeholder tokens and sentence boundaries.
const MAX_INPUT = 20_000;
const CHUNK = 900;
const TOKEN = /⟦(\d+)⟧/g;

interface Chunk {
  text: string;
  appendAfter: string;
}

interface Prepared {
  chunks: Chunk[];
  restore: string[];
  newlineIds: Set<number>;
}

function prepare(markdown: string): Prepared {
  const restore: string[] = [];
  const newlineIds = new Set<number>();
  const add = (value: string) => {
    const id = restore.length;
    restore.push(value);
    return `⟦${id}⟧`;
  };
  const newline = () => {
    const id = restore.length;
    restore.push("\n");
    newlineIds.add(id);
    return `⟦${id}⟧`;
  };

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let text = "";
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) text += newline();
    const line = lines[i];
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1][0];
      const length = fence[1].length;
      let block = line;
      let end = i + 1;
      for (; end < lines.length; end++) {
        block += "\n" + lines[end];
        if (lines[end].trim().startsWith(marker.repeat(length))) break;
      }
      text += add(block);
      i = end;
      continue;
    }
    const withCode = line.replace(/(`+)([^`\n]+?)\1/g, (match) => add(match));
    text += withCode.replace(/https?:\/\/[^\s)>\]]+/g, (match) => add(match));
  }

  const pieces = text.split(/(⟦\d+⟧)/).filter(Boolean);
  const logicalLines: string[] = [];
  let current = "";
  for (const piece of pieces) {
    current += piece;
    const match = /^⟦(\d+)⟧$/.exec(piece);
    if (match && newlineIds.has(Number(match[1]))) {
      logicalLines.push(current);
      current = "";
    }
  }
  if (current) logicalLines.push(current);

  const chunks: Chunk[] = [];
  let buffer = "";
  const flush = (appendAfter: string) => {
    if (buffer) {
      chunks.push({ text: buffer, appendAfter });
      buffer = "";
    }
  };

  for (const line of logicalLines) {
    if (line.length <= CHUNK) {
      if (buffer && buffer.length + line.length > CHUNK) flush("");
      buffer += line;
      continue;
    }
    flush("");
    const atoms = line.match(/⟦\d+⟧|[ \t]+|[^ \t]+/g) ?? [];
    let part = "";
    for (const atom of atoms) {
      if (part && part.length + atom.length > CHUNK) {
        chunks.push({ text: part, appendAfter: " " });
        part = "";
      }
      if (atom.length > CHUNK) {
        for (let start = 0; start < atom.length; start += CHUNK) {
          if (part) {
            chunks.push({ text: part, appendAfter: " " });
            part = "";
          }
          chunks.push({ text: atom.slice(start, start + CHUNK), appendAfter: " " });
        }
      } else {
        part += atom;
      }
    }
    if (part) chunks.push({ text: part, appendAfter: "" });
  }
  flush("");
  return { chunks, restore, newlineIds };
}

function restoreChunk(text: string, restore: string[], newlineIds: Set<number>): string {
  const withNewlines = text.replace(/[ \t]*⟦(\d+)⟧[ \t]*/g, (match, idText: string) =>
    newlineIds.has(Number(idText)) ? "\n" : match,
  );
  return withNewlines.replace(TOKEN, (match, idText: string) => restore[Number(idText)] ?? match);
}

async function translatePart(
  input: string,
  spec: TranslateSpec,
  apiKey: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<string> {
  const res = await fetchImpl(SARVAM_TRANSLATE_URL, {
    method: "POST",
    headers: {
      "api-subscription-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      input,
      source_language_code: "en-IN",
      target_language_code: spec.target,
      model: SARVAM_TRANSLATE_MODEL,
      mode: spec.mode,
      output_script: spec.script,
      numerals_format: "international",
    }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as {
    translated_text?: unknown;
    error?: { message?: string };
  };
  if (!res.ok || typeof data.translated_text !== "string") {
    const detail =
      typeof data.error?.message === "string" ? data.error.message : `${res.status} ${res.statusText}`;
    throw new Error(`Sarvam Mayura HTTP ${res.status}: ${detail}`.trim());
  }
  return data.translated_text;
}

/** Translate lesson Markdown with Mayura while keeping code blocks, inline code, URLs and line breaks intact. */
export async function translateNotes(
  markdown: string,
  language: TranslateLanguage,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
) {
  if (!markdown.trim()) return { markdown, partial: false };
  if (markdown.length > MAX_INPUT) throw new Error("Lesson notes are too long to translate");
  const { chunks, restore, newlineIds } = prepare(markdown);
  const output: string[] = [];
  let partial = false;
  let translatedCount = 0;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    // Bound fan-out and preserve the order of the original lesson.
    for (let offset = 0; offset < chunks.length; offset += 2) {
      const batch = await Promise.all(chunks.slice(offset, offset + 2).map(async ({ text, appendAfter }) => {
        const original = () => restoreChunk(text, restore, newlineIds) + appendAfter;
        if (!text.replace(TOKEN, "").trim()) return original();
        const translated = await translatePart(text, SPECS[language], apiKey, fetchImpl, controller.signal);
        // Reject lost, reordered, duplicated or invented tokens in this section only.
        if (!translated.trim() || (text.match(TOKEN) ?? []).join() !== (translated.match(TOKEN) ?? []).join()) {
          partial = true;
          return original();
        }
        translatedCount++;
        return restoreChunk(translated, restore, newlineIds) + appendAfter;
      }));
      output.push(...batch);
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  if (partial && !translatedCount) throw new Error("No safe translation returned");
  return { markdown: output.join(""), partial };
}
