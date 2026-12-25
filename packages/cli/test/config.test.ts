// XDG config loader tests: missing files are not errors, per-key env fallback
// lives in the provider resolver, coaching prompt lives only in system-prompt.md.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadUserConfig, resolveTranscribeOptions, resolveVoiceOptions } from "../src/config";

let home: string;
let prev: string | undefined;

beforeAll(() => {
  prev = process.env.XDG_CONFIG_HOME;
  home = mkdtempSync(join(tmpdir(), "lyceum-cfg-"));
  process.env.XDG_CONFIG_HOME = home;
});

afterAll(() => {
  if (prev === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prev;
  try {
    rmSync(home, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

test("no config dir -> empty config, never throws", () => {
  const c = loadUserConfig();
  expect(c.provider).toEqual({});
  expect(c.voice).toEqual({});
  expect(c.systemPrompt).toBeUndefined();
  expect(c.skillsDir).toBe(join(home, "lyceum", "skills"));
});

test("invalid config.json is ignored, not fatal", () => {
  mkdirSync(join(home, "lyceum"), { recursive: true });
  writeFileSync(join(home, "lyceum", "config.json"), "{nope");
  const c = loadUserConfig();
  expect(c.provider).toEqual({});
});

test("parses config.json provider and ignores removed keys", () => {
  writeFileSync(
    join(home, "lyceum", "config.json"),
    JSON.stringify({
      provider: { apiKey: "k", baseUrl: "https://x/v1", model: "m" },
      defaultCourse: "/courses/express",
      extra: "ignored",
    }),
  );
  const c = loadUserConfig();
  expect(c.provider).toEqual({ apiKey: "k", baseUrl: "https://x/v1", model: "m" });
  expect(c.systemPrompt).toBeUndefined();
  expect("defaultCourse" in c).toBe(false);
});

test("ignores config.json systemPrompt; system-prompt.md is the only source", () => {
  writeFileSync(join(home, "lyceum", "config.json"), JSON.stringify({ systemPrompt: "json prompt" }));
  const withoutFile = loadUserConfig();
  expect(withoutFile.systemPrompt).toBeUndefined();
  writeFileSync(join(home, "lyceum", "system-prompt.md"), "file prompt");
  const c = loadUserConfig();
  expect(c.systemPrompt).toBe("file prompt");
});

test("parses the voice block and env vars win over it", () => {
  writeFileSync(
    join(home, "lyceum", "config.json"),
    JSON.stringify({
      voice: { apiKey: "cfg-sarvam", model: "bulbul:v3", speaker: "priya", languageCode: "hi-IN" },
    }),
  );
  const c = loadUserConfig();
  expect(c.voice).toEqual({ apiKey: "cfg-sarvam", model: "bulbul:v3", speaker: "priya", languageCode: "hi-IN" });
  const saved = {
    SARVAM_API_KEY: process.env.SARVAM_API_KEY,
    SARVAM_TTS_LANGUAGE: process.env.SARVAM_TTS_LANGUAGE,
  };
  delete process.env.SARVAM_API_KEY;
  delete process.env.SARVAM_TTS_LANGUAGE;
  try {
    expect(resolveVoiceOptions(c)).toMatchObject({
      apiKey: "cfg-sarvam",
      model: "bulbul:v3",
      speaker: "priya",
      languageCode: "hi-IN",
    });
    process.env.SARVAM_API_KEY = "env-sarvam";
    process.env.SARVAM_TTS_LANGUAGE = "ta-IN";
    expect(resolveVoiceOptions(c)).toMatchObject({
      apiKey: "env-sarvam",
      model: "bulbul:v3",
      speaker: "priya",
      languageCode: "ta-IN",
    });
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("parses Saaras STT settings and env vars win over them", () => {
  writeFileSync(
    join(home, "lyceum", "config.json"),
    JSON.stringify({
      voice: {
        apiKey: "cfg-sarvam",
        sttModel: "saaras:v4",
        sttLanguageCode: "hi-IN",
        sttMode: "codemix",
      },
    }),
  );
  const c = loadUserConfig();
  expect(c.voice).toMatchObject({
    sttModel: "saaras:v4",
    sttLanguageCode: "hi-IN",
    sttMode: "codemix",
  });
  const saved = {
    SARVAM_API_KEY: process.env.SARVAM_API_KEY,
    SARVAM_STT_MODEL: process.env.SARVAM_STT_MODEL,
    SARVAM_STT_MODE: process.env.SARVAM_STT_MODE,
    SARVAM_STT_LANGUAGE: process.env.SARVAM_STT_LANGUAGE,
  };
  delete process.env.SARVAM_API_KEY;
  delete process.env.SARVAM_STT_MODEL;
  delete process.env.SARVAM_STT_MODE;
  delete process.env.SARVAM_STT_LANGUAGE;
  try {
    expect(resolveTranscribeOptions(c)).toMatchObject({
      apiKey: "cfg-sarvam",
      model: "saaras:v4",
      mode: "codemix",
      languageCode: "hi-IN",
    });
    process.env.SARVAM_API_KEY = "env-sarvam";
    process.env.SARVAM_STT_MODEL = "saaras:v4";
    process.env.SARVAM_STT_MODE = "translate";
    process.env.SARVAM_STT_LANGUAGE = "ta-IN";
    expect(resolveTranscribeOptions(c)).toMatchObject({
      apiKey: "env-sarvam",
      model: "saaras:v4",
      mode: "translate",
      languageCode: "ta-IN",
    });
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("truncates an oversized system prompt", () => {
  rmSync(join(home, "lyceum", "system-prompt.md"), { force: true });
  writeFileSync(join(home, "lyceum", "system-prompt.md"), "x".repeat(9_000));
  const c = loadUserConfig();
  expect(c.systemPrompt?.endsWith("\n…(truncated)")).toBe(true);
  expect(c.systemPrompt!.length).toBe(8_000 + "\n…(truncated)".length);
});
