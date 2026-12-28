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
  if (!findModule(body.moduleId)) return new Response("Unknown lesson", { status: 404 });
  const denied = body.say === true ? await guard(req, "chat", "speak") : await guard(req, "chat");
  if (denied) return denied;
  return ndjson(chatEvents(body));
}
