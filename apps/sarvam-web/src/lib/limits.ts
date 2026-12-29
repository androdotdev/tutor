import { createHash } from "node:crypto";

export type LimitKind = "stt" | "chat" | "speak" | "translate";

export interface RateLimits {
  perIp: Record<LimitKind, number>;
  global: Record<LimitKind, number>;
  ttsMaxChars: number;
}

export const DEFAULT_LIMITS: RateLimits = {
  perIp: { stt: 8, chat: 12, speak: 12, translate: 4 },
  global: { stt: 100, chat: 150, speak: 150, translate: 40 },
  ttsMaxChars: 500,
};

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function resolveLimits(): RateLimits {
  return {
    perIp: {
      stt: positiveInt(process.env.LYCEUM_LIMIT_STT, DEFAULT_LIMITS.perIp.stt),
      chat: positiveInt(process.env.LYCEUM_LIMIT_CHAT, DEFAULT_LIMITS.perIp.chat),
      speak: positiveInt(process.env.LYCEUM_LIMIT_SPEAK, DEFAULT_LIMITS.perIp.speak),
      translate: positiveInt(process.env.LYCEUM_LIMIT_TRANSLATE, DEFAULT_LIMITS.perIp.translate),
    },
    global: {
      stt: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_STT, DEFAULT_LIMITS.global.stt),
      chat: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_CHAT, DEFAULT_LIMITS.global.chat),
      speak: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_SPEAK, DEFAULT_LIMITS.global.speak),
      translate: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_TRANSLATE, DEFAULT_LIMITS.global.translate),
    },
    ttsMaxChars: positiveInt(process.env.LYCEUM_TTS_MAX_CHARS, DEFAULT_LIMITS.ttsMaxChars),
  };
}

// Reserve all paid operations in one atomic command. Never retry an ambiguous
// write or fall back to an instance-local counter. Each UTC day has a new hash.
export const reserveScript = `
for i = 1, #ARGV, 2 do
  if tonumber(redis.call("HGET", KEYS[1], ARGV[i]) or "0") >= tonumber(ARGV[i+1]) then
    return 0
  end
end
for i = 1, #ARGV, 2 do
  redis.call("HINCRBY", KEYS[1], ARGV[i], 1)
end
redis.call("EXPIRE", KEYS[1], 90000)
return 1
`;

function bucket(req: Request) {
  const day = new Date().toISOString().slice(0, 10);
  const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const visitor = createHash("sha256").update(day + ":" + ip).digest("hex");
  return { key: "lyceum:quota:" + day, visitor, resetAt: Date.parse(day) + 86400000 };
}

export async function command(args: string[]): Promise<unknown> {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.startsWith("https://") || !token || process.env.LYCEUM_PAUSE_AI === "1") {
    throw new Error("Demo unavailable");
  }
  const response = await fetch(url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error("Quota store unavailable");
  const { result, error } = await response.json();
  if (error || result === undefined) throw new Error("Invalid store response");
  return result;
}

export async function readQuota(req: Request) {
  const kinds: LimitKind[] = ["chat", "stt", "speak", "translate"];
  const { key, visitor, resetAt } = bucket(req);
  const fields = kinds.flatMap(kind => [kind, visitor + ":" + kind]);
  const result = await command(["HMGET", key, ...fields]);
  if (!Array.isArray(result) || result.length !== fields.length ||
      result.some(n => n !== null && !/^\d+$/.test(String(n)))) throw new Error("Invalid usage");
  const limits = resolveLimits();
  const items = kinds.map((kind, i) => {
    const limit = limits.perIp[kind];
    const personal = limit - Number(result[i * 2 + 1]);
    const shared = limits.global[kind] - Number(result[i * 2]);
    return { kind, limit, remaining: Math.max(0, Math.min(personal, shared)), shared: shared < personal };
  });
  return { items, resetAt };
}

// Keep shared attempts charged because providers can bill unsuccessful calls.
// Only return unused personal reservations, against their original UTC bucket.
const refundScript = `
for _, field in ipairs(ARGV) do
  if tonumber(redis.call("HGET", KEYS[1], field) or "0") > 0 then
    redis.call("HINCRBY", KEYS[1], field, -1)
  end
end
return 1
`;

export type Settle = (...delivered: LimitKind[]) => Promise<void>;

export async function reserve(req: Request, kinds: LimitKind[]): Promise<Settle | null> {
  const limits = resolveLimits();
  const { key, visitor } = bucket(req);
  const fields = kinds.flatMap(kind => [
    kind, String(limits.global[kind]), visitor + ":" + kind, String(limits.perIp[kind]),
  ]);
  const result = await command(["EVAL", reserveScript, "1", key, ...fields]);
  if (result !== 0 && result !== 1) throw new Error("Invalid quota response");
  if (!result) return null;
  let settled = false;
  return async (...delivered) => {
    if (settled) return;
    settled = true;
    const unused = kinds.filter(kind => !delivered.includes(kind));
    if (!unused.length) return;
    try {
      await command(["EVAL", refundScript, "1", key, ...unused.map(kind => visitor + ":" + kind)]);
    } catch {
      // Retrying an ambiguous write could refund a different request.
      console.warn("Could not confirm personal quota refund", unused);
    }
  };
}

export { clampTtsText } from "../generated/speech";
