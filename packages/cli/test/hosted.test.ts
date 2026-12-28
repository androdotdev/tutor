import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveCourse, type ModuleDesc } from "@tutor/shared";
import type { ProviderSelection } from "@tutor/llms";
import type { UserConfig } from "../src/config";
import {
  clampTtsText,
  clientIp,
  getOrCreateSessionId,
  HostedRateLimiter,
  hostedSessionRoot,
} from "../src/hosted";
import { createWebFetchHandler, isAllowedRequest } from "../src/web";

describe("hosted rate limiter", () => {
  test("enforces per-IP and global daily limits and resets on next UTC day", () => {
    let clock = Date.parse("2026-12-27T10:00:00Z");
    const limiter = new HostedRateLimiter(
      {
        perIp: { stt: 2, chat: 3, speak: 3 },
        global: { stt: 3, chat: 10, speak: 10 },
        ttsMaxChars: 500,
      },
      () => clock,
    );

    expect(limiter.take("1.1.1.1", "stt").ok).toBe(true);
    expect(limiter.take("1.1.1.1", "stt").ok).toBe(true);
    const ipBlocked = limiter.take("1.1.1.1", "stt");
    expect(ipBlocked.ok).toBe(false);
    if (!ipBlocked.ok) expect(ipBlocked.scope).toBe("ip");

    // Different IP gets 1 slot left globally.
    expect(limiter.take("2.2.2.2", "stt").ok).toBe(true);
    const globalBlocked = limiter.take("2.2.2.2", "stt");
    expect(globalBlocked.ok).toBe(false);
    if (!globalBlocked.ok) expect(globalBlocked.scope).toBe("global");

    // Next UTC day resets all counters.
    clock = Date.parse("2026-12-28T00:01:00Z");
    expect(limiter.take("1.1.1.1", "stt").ok).toBe(true);
  });

  test("clamps TTS text cleanly on sentence/word boundaries", () => {
    const text = "First sentence. Second sentence is longer and keeps going. Third sentence here.";
    expect(clampTtsText(text, 40)).toBe("First sentence.");
    expect(clampTtsText("short text", 500)).toBe("short text");
  });

  test("reads client IP from x-forwarded-for and creates stable session IDs", () => {
    const req = new Request("https://demo.hf.space/api/modules", {
      headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
    });
    expect(clientIp(req)).toBe("203.0.113.5");
    const first = getOrCreateSessionId(req);
    expect(first.isNew).toBe(true);

    const repeat = new Request("https://demo.hf.space/api/modules", {
      headers: { cookie: `lyceum_sid=${first.id}` },
    });
    const second = getOrCreateSessionId(repeat);
    expect(second.isNew).toBe(false);
    expect(second.id).toBe(first.id);
  });
});

describe("hosted web handler guards", () => {
  let root: string;
  let modules: ModuleDesc[];
  let config: UserConfig;
  const provider: ProviderSelection = {
    provider: "openai",
    modelId: "fake",
    baseUrl: "http://127.0.0.1:1/v1",
    label: "fake",
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "lyceum-hosted-"));
    const mod = join(root, "modules", "01-demo");
    mkdirSync(join(mod, "tests"), { recursive: true });
    mkdirSync(join(mod, "exercise"), { recursive: true });
    writeFileSync(join(mod, "README.md"), "# Demo\n");
    writeFileSync(join(mod, "tests", "index.test.js"), "");
    writeFileSync(join(mod, "exercise", "index.js"), "");
    modules = await resolveCourse(root);
    config = { dir: join(root, "cfg"), provider: {}, voice: {}, skillsDir: join(root, "skills") };
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("allows same-origin non-loopback hosts in hosted mode and rejects cross-site origins", () => {
    expect(isAllowedRequest("my-space.hf.space", "https://my-space.hf.space", 7860, true)).toBe(true);
    expect(isAllowedRequest("my-space.hf.space", "https://evil.example", 7860, true)).toBe(false);
    expect(isAllowedRequest("my-space.hf.space", null, 7860, true)).toBe(true);
  });

  test("returns session cookie and 429 when hosted STT limit is hit", async () => {
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      hosted: true,
      port: 7860,
      limits: {
        perIp: { stt: 1, chat: 1, speak: 1 },
        global: { stt: 5, chat: 5, speak: 5 },
        ttsMaxChars: 500,
      },
      transcribe: async () => ({ transcript: "hi" }),
    });

    const first = await handler(
      new Request("https://my-space.hf.space/api/stt", {
        method: "POST",
        headers: { host: "my-space.hf.space", "x-forwarded-for": "1.2.3.4" },
        body: "audio",
      }),
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("set-cookie")).toContain("lyceum_sid=");

    const second = await handler(
      new Request("https://my-space.hf.space/api/stt", {
        method: "POST",
        headers: { host: "my-space.hf.space", "x-forwarded-for": "1.2.3.4" },
        body: "audio",
      }),
    );
    expect(second.status).toBe(429);
    expect(await second.text()).toContain("Daily demo limit reached");
  });
});

test("hosted history is outside the course and scoped to its canonical path", () => {
  const home = mkdtempSync(join(tmpdir(), "lyceum-session-test-"));
  try {
    for (const name of ["one", "two"]) mkdirSync(join(home, name));
    const first = hostedSessionRoot(join(home, "one"), home);
    expect(first.startsWith(join(home, ".lyceum", "hosted"))).toBe(true);
    expect(first).not.toBe(hostedSessionRoot(join(home, "two"), home));
    expect(() => hostedSessionRoot(home, home)).toThrow("outside the course");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
