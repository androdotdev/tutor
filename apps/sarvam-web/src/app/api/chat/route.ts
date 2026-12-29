import { findModule } from "../../../lib/course";
import { guard, ndjson } from "../../../lib/http";
import { chatEvents } from "../../../lib/voice-events";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {

  let body: Parameters<typeof chatEvents>[0];
  try {
    body = (await req.json()) as Parameters<typeof chatEvents>[0];
  } catch {
    return new Response("invalid JSON", { status: 400 });
  }
  if (typeof body?.text !== "string" || !body.text.trim() || typeof body?.moduleId !== "string") {
    return new Response("moduleId and text are required", { status: 400 });
  }
  if (body.sharedCode !== undefined && (typeof body.sharedCode !== "string" || body.sharedCode.length > 8000)) {
    return new Response("Invalid code attachment (8,000 characters maximum)", { status: 400 });
  }
  if (!findModule(body.moduleId)) return new Response("Unknown lesson", { status: 404 });
  const settle = body.say === true ? await guard(req, "chat", "speak") : await guard(req, "chat");
  if (settle instanceof Response) return settle;
  return ndjson(chatEvents(body), settle);
}
