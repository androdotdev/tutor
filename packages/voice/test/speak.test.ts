// Sarvam TTS wrapper: request shape, base64 decode, key/env handling, chunking,
// and playback injection. No network or audio device touched.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { MAX_TTS_CHARS, markdownToSpeech, speak, splitText, textToSpeech, type SpeechOptions } from "../src/speak";

const ENV_KEYS = [
  "SARVAM_API_KEY",
  "SARVAM_TTS_MODEL",
  "SARVAM_TTS_SPEAKER",
  "SARVAM_TTS_LANGUAGE",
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

function mockFetch(audioChunks: string[], capture?: { url?: string; init?: RequestInit }) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    if (capture) {
      capture.url = String(url);
      capture.init = init;
    }
    return new Response(
      JSON.stringify({ request_id: "req-1", audios: audioChunks }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as unknown as typeof fetch;
}

describe("splitText", () => {
  test("empty -> []", () => {
    expect(splitText("   \n ")).toEqual([]);
  });

  test("short text is a single chunk", () => {
    expect(splitText("Hello there.")).toEqual(["Hello there."]);
  });

  test("long replies split under the limit at sentence boundaries", () => {
    const sentence = "This is a sentence that takes up a fair amount of room. ";
    const text = sentence.repeat(80);
    const chunks = splitText(text, 500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(500);
    expect(chunks.join(" ").replace(/\s+/g, " ").trim()).toBe(text.replace(/\s+/g, " ").trim());
  });

  test("a giant token is hard-sliced", () => {
    const chunks = splitText("x".repeat(MAX_TTS_CHARS * 2 + 5));
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(MAX_TTS_CHARS);
  });
});

describe("markdownToSpeech", () => {
  test("strips emphasis markers and backticks so TTS does not read them", () => {
    const text = markdownToSpeech("Explain **side effects** and `run_tests` in plain words.");
    expect(text).toBe("Explain side effects and run tests in plain words.");
  });

  test("replaces fenced code blocks with a short placeholder", () => {
    const text = markdownToSpeech("Try this:\n```js\nconst answer = 42;\n```\nThen explain it.");
    expect(text).toContain("Code example.");
    expect(text).not.toContain("const answer");
  });

  test("handles headings, links, and bullets", () => {
    const text = markdownToSpeech("## Goal\n- Read [the docs](https://example.com)\n- Try `x`");
    expect(text).toBe("Goal\nRead the docs\nTry x");
  });
});

describe("textToSpeech", () => {
  test("posts the Sarvam payload and decodes base64 audio", async () => {
    const capture: { url?: string; init?: RequestInit } = {};
    const audio = Buffer.from("fake-wav-bytes");
    const result = await textToSpeech("नमस्ते", {
      apiKey: "test-key",
      languageCode: "hi-IN",
      model: "bulbul:v3",
      speaker: "shubh",
      pace: 1.1,
      fetchImpl: mockFetch([audio.toString("base64")], capture),
    });
    expect(capture.url).toBe("https://api.sarvam.ai/text-to-speech");
    expect(capture.init?.method).toBe("POST");
    const headers = capture.init?.headers as Record<string, string>;
    expect(headers["api-subscription-key"]).toBe("test-key");
    const body = JSON.parse(String(capture.init?.body));
    expect(body).toMatchObject({
      text: "नमस्ते",
      language_code: "hi-IN",
      model: "bulbul:v3",
      speaker: "shubh",
      pace: 1.1,
    });
    expect(result.audio.equals(audio)).toBe(true);
    expect(result.mimeType).toBe("audio/wav");
    expect(result.requestId).toBe("req-1");
  });

  test("reads SARVAM_API_KEY and TTS settings from env when not passed", async () => {
    process.env.SARVAM_API_KEY = "env-key";
    process.env.SARVAM_TTS_MODEL = "bulbul:v3";
    process.env.SARVAM_TTS_SPEAKER = "priya";
    process.env.SARVAM_TTS_LANGUAGE = "ta-IN";
    const capture: { init?: RequestInit } = {};
    await textToSpeech("vanakkam", { fetchImpl: mockFetch([Buffer.from("a").toString("base64")], capture) });
    const headers = capture.init?.headers as Record<string, string>;
    expect(headers["api-subscription-key"]).toBe("env-key");
    const body = JSON.parse(String(capture.init?.body));
    expect(body).toMatchObject({
      language_code: "ta-IN",
      model: "bulbul:v3",
      speaker: "priya",
    });
  });

  test("missing key throws before any request", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof fetch;
    await expect(textToSpeech("hi", { fetchImpl })).rejects.toThrow("SARVAM_API_KEY");
    expect(called).toBe(false);
  });

  test("HTTP errors surface the server message", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: "bad speaker" } }), { status: 400 })) as unknown as typeof fetch;
    await expect(textToSpeech("hi", { apiKey: "k", fetchImpl })).rejects.toThrow("Sarvam TTS HTTP 400: bad speaker");
  });

  test("empty or over-limit text is rejected", async () => {
    await expect(textToSpeech("  ", { apiKey: "k" })).rejects.toThrow("empty");
    await expect(textToSpeech("x".repeat(2501), { apiKey: "k" })).rejects.toThrow("2500");
  });
});

describe("speak", () => {
  test("synthesizes and plays each chunk in order", async () => {
    const played: Buffer[] = [];
    const text = Array.from({ length: 10 }, (_, i) => `${"x".repeat(450)} sentence ${i}.`).join(" ");
    const calls: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      return new Response(
        JSON.stringify({ audios: [Buffer.from(`audio-${calls.length}`).toString("base64")] }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const results = await speak(text, {
      apiKey: "k",
      fetchImpl,
      playAudio: async (audio) => {
        played.push(audio);
      },
    });
    expect(results.length).toBeGreaterThan(1);
    expect(played.length).toBe(results.length);
    expect(played[0].toString()).toBe("audio-1");
    expect(calls.length).toBe(results.length);
  });

  test("play:false returns audio without playing", async () => {
    let played = false;
    const results = await speak("hello", {
      apiKey: "k",
      play: false,
      fetchImpl: mockFetch([Buffer.from("audio").toString("base64")]),
      playAudio: async () => {
        played = true;
      },
    });
    expect(results).toHaveLength(1);
    expect(played).toBe(false);
  });

  test("empty text returns [] and makes no requests", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof fetch;
    const results = await speak("   ", { apiKey: "k", fetchImpl, playAudio: async () => {} });
    expect(results).toEqual([]);
    expect(called).toBe(false);
  });

  test("sends sanitized markdown text to TTS", async () => {
    let sent = "";
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)).text;
      return new Response(JSON.stringify({ audios: [Buffer.from("audio").toString("base64")] }), { status: 200 });
    }) as unknown as typeof fetch;
    await speak("Explain **side effects** and `run_tests`.", {
      apiKey: "k",
      fetchImpl,
      playAudio: async () => {},
    });
    expect(sent).toBe("Explain side effects and run tests.");
  });
});

// Compile-time shape check for exported options.
const _opts: SpeechOptions = { languageCode: "en-IN" };
void _opts;
