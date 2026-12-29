import { guard, ndjson } from "../../../lib/http";
import { parseLanguage, speakEvents } from "../../../lib/voice-events";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {

  let body: { text?: unknown; language?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return new Response("invalid JSON", { status: 400 });
  }
  if (typeof body.text !== "string" || !body.text.trim()) {
    return new Response("text is required", { status: 400 });
  }
  const settle = await guard(req, "speak");
  if (settle instanceof Response) return settle;
  return ndjson(speakEvents(body.text, parseLanguage(body.language)), settle);
}
