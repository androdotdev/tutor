import { randomUUID } from "node:crypto";

export type LimitKind = "stt" | "chat" | "speak";

export interface RateLimits {
  perIp: Record<LimitKind, number>;
  global: Record<LimitKind, number>;
  ttsMaxChars: number;
}

export const DEFAULT_HOSTED_LIMITS: RateLimits = {
  perIp: { stt: 8, chat: 12, speak: 12 },
  global: { stt: 100, chat: 150, speak: 150 },
  ttsMaxChars: 500,
};

function positiveInt(envValue: string | undefined, fallback: number): number {
  if (!envValue) return fallback;
  const n = Number.parseInt(envValue, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function resolveHostedLimits(env: NodeJS.ProcessEnv = process.env): RateLimits {
  return {
    perIp: {
      stt: positiveInt(env.LYCEUM_LIMIT_STT, DEFAULT_HOSTED_LIMITS.perIp.stt),
      chat: positiveInt(env.LYCEUM_LIMIT_CHAT, DEFAULT_HOSTED_LIMITS.perIp.chat),
      speak: positiveInt(env.LYCEUM_LIMIT_SPEAK, DEFAULT_HOSTED_LIMITS.perIp.speak),
    },
    global: {
      stt: positiveInt(env.LYCEUM_GLOBAL_LIMIT_STT, DEFAULT_HOSTED_LIMITS.global.stt),
      chat: positiveInt(env.LYCEUM_GLOBAL_LIMIT_CHAT, DEFAULT_HOSTED_LIMITS.global.chat),
      speak: positiveInt(env.LYCEUM_GLOBAL_LIMIT_SPEAK, DEFAULT_HOSTED_LIMITS.global.speak),
    },
    ttsMaxChars: positiveInt(env.LYCEUM_TTS_MAX_CHARS, DEFAULT_HOSTED_LIMITS.ttsMaxChars),
  };
}

export type LimitDecision =
  | { ok: true; remainingIp: number; remainingGlobal: number }
  | { ok: false; scope: "ip" | "global"; message: string };

const LOCAL_INSTALL_HINT = "Install locally with `bun install -g @androff/tutor-ai` for unlimited use.";

/**
 * In-memory UTC-day rate limiter protecting hosted Sarvam + LLM credits.
 * Tracks both per-IP quotas and a hard global daily circuit-breaker.
 */
export class HostedRateLimiter {
  private day = "";
  private byIp = new Map<string, Record<LimitKind, number>>();
  private totals: Record<LimitKind, number> = { stt: 0, chat: 0, speak: 0 };

  constructor(
    private readonly limits: RateLimits = DEFAULT_HOSTED_LIMITS,
    private readonly now: () => number = Date.now,
  ) {}

  private rollover() {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.byIp.clear();
      this.totals = { stt: 0, chat: 0, speak: 0 };
    }
  }

  take(ip: string, kind: LimitKind): LimitDecision {
    this.rollover();
    const globalLimit = this.limits.global[kind];
    if (this.totals[kind] >= globalLimit) {
      return {
        ok: false,
        scope: "global",
        message: `Today's free demo quota is reached. ${LOCAL_INSTALL_HINT}`,
      };
    }
    const ipLimit = this.limits.perIp[kind];
    let counts = this.byIp.get(ip);
    if (!counts) {
      counts = { stt: 0, chat: 0, speak: 0 };
      this.byIp.set(ip, counts);
    }
    if (counts[kind] >= ipLimit) {
      const label = kind === "stt" ? "voice clips" : kind === "chat" ? "tutor messages" : "spoken replies";
      return {
        ok: false,
        scope: "ip",
        message: `Daily demo limit reached (${ipLimit} ${label}/day). ${LOCAL_INSTALL_HINT}`,
      };
    }
    counts[kind] += 1;
    this.totals[kind] += 1;
    return {
      ok: true,
      remainingIp: ipLimit - counts[kind],
      remainingGlobal: globalLimit - this.totals[kind],
    };
  }
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || "unknown";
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

export function sessionCookieHeader(id: string): string {
  return `${SID_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax`;
}

/** Cap synthesized TTS text in hosted mode so a long reply cannot drain credits. */
export function clampTtsText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (maxChars <= 0 || trimmed.length <= maxChars) return trimmed;
  const slice = trimmed.slice(0, maxChars);
  const boundary = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "), slice.lastIndexOf("। "));
  if (boundary >= Math.floor(maxChars * 0.25)) return slice.slice(0, boundary + 1).trim();
  const ws = slice.lastIndexOf(" ");
  return (ws > 0 ? slice.slice(0, ws) : slice).trim();
}
