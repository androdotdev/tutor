import { isLanguage, type Language } from "./languages";
import type { StreamEvent } from "./http";
import { resolveLimits } from "./limits";
import { streamSarvamChat, synthesizeReply, type ChatTurn } from "./sarvam";
import { buildChatMessages, type HistoryTurn } from "./tutor";

export function parseLanguage(value: unknown): Language | undefined {
  return isLanguage(value) ? value : undefined;
}

export async function* speakEvents(text: string, language?: Language): AsyncGenerator<StreamEvent> {
  try {
    const urls = await synthesizeReply(text, language, resolveLimits().ttsMaxChars);
    for (const url of urls) yield { type: "audio", url };
  } catch (err) {
    yield { type: "voice-error", message: (err as Error).message };
  }
}

export async function* chatEvents(body: {
    moduleId: string;
    sharedCode?: string;
    text: string;
    say?: boolean;
    language?: unknown;
    history?: HistoryTurn[];
  },
): AsyncGenerator<StreamEvent> {
  const { findModule } = await import("./course");
  const mod = findModule(body.moduleId);
  if (!mod) {
    yield { type: "error", message: "module not found" };
    return;
  }
  const language = parseLanguage(body.language);
  const safeHistory = Array.isArray(body.history)
    ? body.history.slice(-6)
        .filter((t) => t && (t.who === "user" || t.who === "assistant") && typeof t.text === "string")
        .map((t) => ({ who: t.who, text: t.text.slice(0, 1200) }))
    : [];
  const messages: ChatTurn[] = buildChatMessages(mod, safeHistory, body.text.slice(0, 4000), language, body.sharedCode);

  let reply = "";
  for await (const chunk of streamSarvamChat(messages)) {
    reply += chunk;
    yield { type: "text", text: chunk };
  }
  if (!reply.trim()) {
    yield { type: "error", message: "Sarvam 105B returned an empty reply" };
    return;
  }
  if (body.say === true) {
    try {
      const urls = await synthesizeReply(reply, language, resolveLimits().ttsMaxChars);
      for (const url of urls) yield { type: "audio", url };
    } catch (err) {
      yield { type: "voice-error", message: (err as Error).message };
    }
  }
  yield { type: "done" };
}
