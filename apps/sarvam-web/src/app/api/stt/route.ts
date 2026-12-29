import { isLanguage } from "../../../lib/languages";
import { lessonKeyterms } from "../../../generated/keyterms";
import { findModule } from "../../../lib/course";
import { guard } from "../../../lib/http";
import { transcribeClip } from "../../../lib/sarvam";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const url = new URL(req.url);
  const requested = url.searchParams.get("language");
  if (requested !== null && !isLanguage(requested)) {
    return new Response("unknown language", { status: 400 });
  }
  const language = isLanguage(requested) ? requested : undefined;
  const moduleId = url.searchParams.get("id");
  const mod = moduleId ? findModule(moduleId) : undefined;
  const keyterms = mod ? lessonKeyterms(mod.readme, mod.title) : [];

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > 4 * 1024 * 1024) {
    return new Response("clip too large", { status: 413 });
  }
  const settle = await guard(req, "stt");
  if (settle instanceof Response) return settle;
  try {
    const result = await transcribeClip(bytes, req.headers.get("content-type") ?? "audio/webm", language, keyterms);
    if (!result.transcript.trim()) throw new Error("No speech detected");
    const headers = new Headers({
      "content-type": "text/plain; charset=utf-8",
      "x-sarvam-stt": "saaras:v4",
    });
    if (result.languageCode) headers.set("x-sarvam-language", result.languageCode);
    if (result.languageProbability !== undefined) headers.set("x-sarvam-confidence", String(result.languageProbability));
    if (keyterms.length) headers.set("x-sarvam-keyterms", String(keyterms.length));
    return new Response(result.transcript, { headers });
  } catch (err) {
    await settle();
    return new Response((err as Error).message, { status: 502 });
  }
}
