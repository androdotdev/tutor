import { createHash, randomUUID } from "node:crypto";

export type LimitKind = "stt" | "chat" | "speak";

export interface RateLimits {
  perIp: Record<LimitKind, number>;
  global: Record<LimitKind, number>;
  ttsMaxChars: number;
}

export const DEFAULT_LIMITS: RateLimits = {
  perIp: { stt: 8, chat: 12, speak: 12 },
  global: { stt: 100, chat: 150, speak: 150 },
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
    },
    global: {
      stt: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_STT, DEFAULT_LIMITS.global.stt),
      chat: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_CHAT, DEFAULT_LIMITS.global.chat),
      speak: positiveInt(process.env.LYCEUM_GLOBAL_LIMIT_SPEAK, DEFAULT_LIMITS.global.speak),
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

export async function reserve(req: Request, kinds: LimitKind[]): Promise<boolean> {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.startsWith("https://") || !token || process.env.LYCEUM_PAUSE_AI === "1") {
    throw new Error("Demo unavailable");
  }
  const limits = resolveLimits();
  const day = new Date().toISOString().slice(0, 10);
  const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const visitor = createHash("sha256").update(day + ":" + ip).digest("hex");
  const fields = kinds.flatMap(kind => [
    kind, String(limits.global[kind]), visitor + ":" + kind, String(limits.perIp[kind]),
  ]);
  const response = await fetch(url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(["EVAL", reserveScript, "1", "lyceum:quota:" + day, ...fields]),
  });
  if (!response.ok) throw new Error("Quota store unavailable");
  const { result } = await response.json();
  if (result !== 0 && result !== 1) throw new Error("Invalid quota response");
  return result === 1;
}

const SID_COOKIE = "lyceum_sid";
const SID_RE = /^[a-f0-9-]{16,64}$/i;

export function getOrCreateSessionId(req: Request): { id: string; isNew: boolean } {
  const cookie = req.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === SID_COOKIE) {
      const val = rest.join("=").trim();
      if (SID_RE.test(val)) return { id: val, isNew: false };
    }
  }
  return { id: randomUUID(), isNew: true };
}

export function sessionCookieHeader(req: Request, id: string): string {
  const secure = req.headers.get("x-forwarded-proto") === "https" ? "; Secure" : "";
  return `${SID_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export function clampTtsText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (maxChars <= 0 || trimmed.length <= maxChars) return trimmed;
  const slice = trimmed.slice(0, maxChars);
  const boundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf("। "),
  );
  if (boundary >= Math.floor(maxChars * 0.25)) return slice.slice(0, boundary + 1).trim();
  const ws = slice.lastIndexOf(" ");
  return (ws > 0 ? slice.slice(0, ws) : slice).trim();
}
