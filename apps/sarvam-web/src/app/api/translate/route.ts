import { findModule } from "../../../lib/course";
import { cachedNotes } from "../../../lib/translation-cache";
import { isLanguage } from "../../../lib/languages";
import { sarvamKey } from "../../../lib/sarvam";
import { canTranslate, translateNotes } from "../../../lib/translate";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  let body: { moduleId?: unknown; language?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return new Response("invalid JSON", { status: 400 });
  }
  if (typeof body?.moduleId !== "string" || !isLanguage(body.language)) {
    return new Response("moduleId and language are required", { status: 400 });
  }
  const mod = findModule(body.moduleId);
  if (!mod) return new Response("Unknown lesson", { status: 404 });
  if (!canTranslate(body.language)) {
    return Response.json({ moduleId: mod.id, language: body.language, markdown: mod.readme });
  }

  const language = body.language;
  return cachedNotes(req, mod.id, mod.readme, language, () =>
    translateNotes(mod.readme, language, sarvamKey()),
  );
}
