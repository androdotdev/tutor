// Sarvam Saaras STT wrapper: multipart request shape, env/config keys, error
// handling, and file-path transcription. No network touched.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_STT_MODEL,
  SARVAM_STT_URL,
  audioMimeType,
  transcribeAudio,
  transcribeFile,
} from "../src/transcribe";

const ENV_KEYS = [
  "SARVAM_API_KEY",
  "SARVAM_STT_MODEL",
  "SARVAM_STT_MODE",
  "SARVAM_STT_LANGUAGE",
] as const;

const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function mockFetch(
  payload: unknown,
  capture?: { url?: string; init?: RequestInit },
  status = 200,
) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    if (capture) {
      capture.url = String(url);
      capture.init = init;
    }
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("audioMimeType", () => {
  test("maps common audio extensions", () => {
    expect(audioMimeType("clip.wav")).toBe("audio/wav");
    expect(audioMimeType("CLIP.MP3")).toBe("audio/mpeg");
    expect(audioMimeType("clip.ogg")).toBe("audio/ogg");
    expect(audioMimeType("clip.m4a")).toBe("audio/mp4");
    expect(audioMimeType("clip.unknown")).toBe("application/octet-stream");
  });
});

describe("transcribeAudio", () => {
  test("posts multipart audio and defaults to saaras:v4 transcribe", async () => {
    const capture: { url?: string; init?: RequestInit } = {};
    const result = await transcribeAudio(new TextEncoder().encode("fake-audio"), {
      apiKey: "test-key",
      fetchImpl: mockFetch(
        {
          request_id: "req-1",
          transcript: "  explain closures  ",
          language_code: "en-IN",
          language_probability: 0.97,
        },
        capture,
      ),
    });
    expect(capture.url).toBe(SARVAM_STT_URL);
    expect(capture.init?.method).toBe("POST");
    const headers = capture.init?.headers as Record<string, string>;
    expect(headers["api-subscription-key"]).toBe("test-key");
    const form = capture.init?.body as FormData;
    expect(form.get("model")).toBe(DEFAULT_STT_MODEL);
    expect(form.get("mode")).toBe("transcribe");
    expect(form.get("language_code")).toBeNull();
    const file = form.get("file") as File;
    expect(file.name).toBe("audio.wav");
    expect(file.type).toBe("audio/wav");
    expect(Buffer.from(await file.arrayBuffer()).toString()).toBe("fake-audio");
    expect(result).toEqual({
      transcript: "explain closures",
      languageCode: "en-IN",
      languageProbability: 0.97,
      requestId: "req-1",
    });
  });

  test("uses explicit options and keyterms", async () => {
    const capture: { init?: RequestInit } = {};
    await transcribeAudio(new TextEncoder().encode("audio"), {
      apiKey: "k",
      model: "saaras:v4",
      mode: "codemix",
      languageCode: "hi-IN",
      keyterms: ["Sarvam", "app.get(path, handler)", "a;b", "Saaras"],
      filename: "voice.mp3",
      mimeType: "audio/mpeg; codecs=mp3",
      fetchImpl: mockFetch({ transcript: "नमस्ते" }, capture),
    });
    const form = capture.init?.body as FormData;
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("mode")).toBe("codemix");
    expect(form.get("language_code")).toBe("hi-IN");
    expect(form.get("keyterms")).toBe('["Sarvam","Saaras"]');
    const file = form.get("file") as File;
    expect(file.name).toBe("voice.mp3");
    expect(file.type).toBe("audio/mpeg");
  });

  test("reads SARVAM_API_KEY and STT settings from env when not passed", async () => {
    process.env.SARVAM_API_KEY = "env-key";
    process.env.SARVAM_STT_MODEL = "saaras:v4";
    process.env.SARVAM_STT_MODE = "translate";
    process.env.SARVAM_STT_LANGUAGE = "ta-IN";
    const capture: { init?: RequestInit } = {};
    await transcribeAudio(new TextEncoder().encode("a"), {
      fetchImpl: mockFetch({ transcript: "vanakkam" }, capture),
    });
    const headers = capture.init?.headers as Record<string, string>;
    expect(headers["api-subscription-key"]).toBe("env-key");
    const form = capture.init?.body as FormData;
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("mode")).toBe("translate");
    expect(form.get("language_code")).toBe("ta-IN");
  });

  test("missing key throws before any request", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof fetch;
    await expect(transcribeAudio(new Uint8Array([1, 2]), { fetchImpl })).rejects.toThrow("SARVAM_API_KEY");
    expect(called).toBe(false);
  });

  test("HTTP errors surface the server message", async () => {
    const fetchImpl = mockFetch(
      { error: { message: "audio too long" } },
      undefined,
      400,
    );
    await expect(
      transcribeAudio(new Uint8Array([1]), { apiKey: "k", fetchImpl }),
    ).rejects.toThrow("Sarvam STT HTTP 400: audio too long");
  });

  test("empty audio and missing transcript are rejected", async () => {
    await expect(transcribeAudio(new Uint8Array(), { apiKey: "k" })).rejects.toThrow("empty");
    await expect(
      transcribeAudio(new Uint8Array([1]), { apiKey: "k", fetchImpl: mockFetch({ request_id: "r" }) }),
    ).rejects.toThrow("no transcript");
  });
});

describe("transcribeFile", () => {
  test("reads the file and infers filename + mime type", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lyceum-stt-"));
    const file = join(dir, "question.ogg");
    writeFileSync(file, "ogg-bytes");
    try {
      const capture: { init?: RequestInit } = {};
      const result = await transcribeFile(file, {
        apiKey: "k",
        fetchImpl: mockFetch({ transcript: "what is a promise?" }, capture),
      });
      expect(result.transcript).toBe("what is a promise?");
      const form = capture.init?.body as FormData;
      const upload = form.get("file") as File;
      expect(upload.name).toBe("question.ogg");
      expect(upload.type).toBe("audio/ogg");
      expect(Buffer.from(await upload.arrayBuffer()).toString()).toBe("ogg-bytes");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
