import { createHash, randomUUID } from "node:crypto";
import { command } from "./limits";
import { guard } from "./http";
import { SARVAM_TRANSLATE_MODEL, type TranslateLanguage } from "./translate";

type Result = { markdown: string; partial: boolean };

// Claim a cold lesson atomically. Only the owner can spend quota or publish.
const claim = `
local cached = redis.call("GET", KEYS[1])
if cached then return cached end
if redis.call("SET", KEYS[2], ARGV[1], "NX", "EX", 65) then return 1 end
return 0`;
const finish = `
if redis.call("GET", KEYS[2]) ~= ARGV[1] then return 0 end
if ARGV[2] then redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3]) end
return redis.call("DEL", KEYS[2])`;

export async function cachedNotes(
  req: Request, moduleId: string, source: string, language: TranslateLanguage,
  generate: () => Promise<Result>,
): Promise<Response> {
  const hash = createHash("sha256").update(JSON.stringify([moduleId, source, language, SARVAM_TRANSLATE_MODEL])).digest("hex");
  const key = `lyceum:notes:v1:{${hash}}`;
  const args = ["2", key, key + ":lock", randomUUID()];
  const reply = (result: Result, cached: boolean) =>
    Response.json({ moduleId, language, markdown: result.markdown, partial: result.partial, cached });
  try {
    const state = await command(["EVAL", claim, ...args]);
    if (typeof state === "string") {
      const hit = JSON.parse(state);
      if (typeof hit?.markdown !== "string" || typeof hit.partial !== "boolean") throw Error();
      return reply(hit, true);
    }
    if (state === 0) return new Response("Translation already in progress. Try again shortly.", {
      status: 409, headers: { "Retry-After": "3" },
    });
    if (state !== 1) throw Error();
  } catch {
    return new Response("Translation store unavailable.", { status: 503 });
  }

  let result: Result | undefined;
  try {
    const settle = await guard(req, "translate");
    if (settle instanceof Response) return settle;
    try {
      result = await generate();
    } catch (error) {
      await settle();
      throw error;
    }
    return reply(result, false);
  } catch {
    return new Response("Notes translation failed. Please try again later.", { status: 502 });
  } finally {
    // A failed cache write must not discard a paid result. The lock expires on its own.
    const payload = result ? [JSON.stringify(result), result.partial ? "900" : "604800"] : [];
    await command(["EVAL", finish, ...args, ...payload]).catch(() => {
      console.warn("Could not finalize the notes translation cache");
    });
  }
}
