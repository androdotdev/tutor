import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveCourse, type ModuleDesc } from "@tutor/shared";
import type { ProviderSelection } from "@tutor/llms";
import type { TutorRuntimeEvent, TutorSession } from "@tutor/agents";
import type { SpeechAudio } from "@tutor/voice";
import type { UserConfig } from "../src/config";
import {
  audioExt,
  createWebFetchHandler,
  extractKeyterms,
  isAllowedRequest,
  nextSpeechChunk,
} from "../src/web";

let root: string;
let modules: ModuleDesc[];
let assetsDir: string;
let config: UserConfig;
const provider: ProviderSelection = {
  provider: "openai",
  modelId: "fake",
  baseUrl: "http://127.0.0.1:1/v1",
  label: "fake",
};

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "lyceum-web-"));
  const moduleDir = join(root, "modules", "01-demo");
  mkdirSync(join(moduleDir, "tests"), { recursive: true });
  mkdirSync(join(moduleDir, "exercise"), { recursive: true });
  mkdirSync(join(moduleDir, "solutions"), { recursive: true });
  writeFileSync(join(moduleDir, "README.md"), "# Demo notes\n\nExplain **side effects**.\n");
  writeFileSync(join(moduleDir, "tests", "index.test.js"), "");
  writeFileSync(join(moduleDir, "exercise", "index.js"), "// student stub\n");
  writeFileSync(join(moduleDir, "solutions", "index.js"), "SECRET SOLUTION\n");
  assetsDir = join(root, "assets");
  mkdirSync(join(assetsDir, "assets"), { recursive: true });
  writeFileSync(join(assetsDir, "index.html"), "<!doctype html><title>lyceum</title>");
  writeFileSync(join(assetsDir, "assets", "app.js"), "console.log('ok');");
  writeFileSync(join(root, "secret.txt"), "top secret");
  modules = await resolveCourse(root);
  config = {
    dir: join(root, "config"),
    provider: {},
    voice: {},
    skillsDir: join(root, "skills"),
  };
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function call(
  handler: (req: Request) => Promise<Response>,
  path: string,
  init: RequestInit = {},
  opts: { host?: string; origin?: string } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("host", opts.host ?? "localhost:4321");
  if (opts.origin) headers.set("origin", opts.origin);
  return handler(new Request(`http://localhost:4321${path}`, { ...init, headers }));
}

function fakeSession(
  deltas: string[],
  reply: string,
  onAsk?: (input: string) => void,
): TutorSession {
  let listener: ((event: TutorRuntimeEvent) => void) | undefined;
  return {
    historyTurns: [],
    async ask(input: string) {
      onAsk?.(input);
      for (const delta of deltas) {
        listener?.({ type: "assistant-text-delta", text: delta, accumulatedText: "" });
      }
      return reply;
    },
    abort() {},
    subscribe(l) {
      listener = l;
      return () => {
        if (listener === l) listener = undefined;
      };
    },
  };
}

describe("web request guards", () => {
  test("only loopback host and same-origin requests are allowed", () => {
    expect(isAllowedRequest("localhost:4321", null, 4321)).toBe(true);
    expect(isAllowedRequest("127.0.0.1:4321", "http://127.0.0.1:4321", 4321)).toBe(true);
    expect(isAllowedRequest("localhost:4321", "http://localhost:4321", 4321)).toBe(true);
    expect(isAllowedRequest("evil.example:4321", null, 4321)).toBe(false);
    expect(isAllowedRequest("localhost:4321", "http://evil.example", 4321)).toBe(false);
    expect(isAllowedRequest("localhost:4321", "null", 4321)).toBe(false);
    expect(isAllowedRequest("localhost:9999", null, 4321)).toBe(false);
  });

  test("handler rejects foreign Host and Origin with 403", async () => {
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
    });
    expect((await call(handler, "/api/modules", {}, { host: "evil.example:4321" })).status).toBe(403);
    expect(
      (await call(handler, "/api/modules", {}, { origin: "http://evil.example" })).status,
    ).toBe(403);
    expect(
      (await call(handler, "/api/modules", {}, { origin: "http://localhost:4321" })).status,
    ).toBe(200);
  });
});

describe("web static + module APIs", () => {
  test("serves the built app shell, assets, and blocks path traversal", async () => {
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
    });
    const index = await call(handler, "/");
    expect(index.status).toBe(200);
    expect(index.headers.get("content-type")).toContain("text/html");
    expect(index.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(await index.text()).toContain("<title>lyceum</title>");

    const js = await call(handler, "/assets/app.js");
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("text/javascript");
    expect(await js.text()).toContain("console.log");

    const trapped = await call(handler, "/..%2fsecret.txt");
    expect(trapped.status).toBe(404);
    expect(await trapped.text()).not.toContain("top secret");
  });

  test("lists modules, returns README notes (never solutions), and loads history", async () => {
    mkdirSync(join(root, "session"), { recursive: true });
    const turns = [
      { who: "user", text: "what did I try?", ts: 1 },
      { who: "assistant", text: "show me your test output", ts: 2 },
    ];
    writeFileSync(join(root, "session", "01.json"), JSON.stringify(turns));

    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
    });
    expect(await (await call(handler, "/api/modules")).json()).toEqual([
      { id: "01", title: "Demo" },
    ]);

    const notes = await (await call(handler, "/api/modules/01/notes")).json();
    expect(notes).toMatchObject({ id: "01", title: "Demo" });
    expect(notes.markdown).toContain("# Demo notes");
    expect(notes.markdown).not.toContain("SECRET SOLUTION");

    expect(await (await call(handler, "/api/modules/01/history")).json()).toEqual(turns);
    expect((await call(handler, "/api/modules/99/notes")).status).toBe(404);
    expect((await call(handler, "/api/modules/99/history")).status).toBe(404);
  });
});

describe("web chat stream and voice", () => {
  test("streams text, saves marked-up reply as cleaned TTS audio, and serves it", async () => {
    const spoken: string[] = [];
    const synthesize = async (text: string): Promise<SpeechAudio> => {
      spoken.push(text);
      return { audio: Buffer.from("RIFFfake"), mimeType: "audio/wav" };
    };
    const deltas = ["Explain **side ", "effects** and `run_tests`."];
    const reply = deltas.join("");
    let asked = "";
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
      synthesize,
      createSession: () => fakeSession(deltas, reply, (input) => (asked = input)),
    });

    const res = await call(handler, "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "01", text: "what is a side effect?", say: true }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");

    const events = (await res.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(asked).toBe("what is a side effect?");
    expect(events.filter((e) => e.type === "text").map((e) => e.text).join("")).toBe(reply);
    expect(events.some((e) => e.type === "done")).toBe(true);

    const audioEvents = events.filter((e) => e.type === "audio");
    expect(audioEvents).toHaveLength(1);
    expect(spoken).toEqual(["Explain side effects and run tests."]);

    const url = String(audioEvents[0].url);
    expect(url).toMatch(/^\/api\/audio\/01\/[\w.-]+\.wav$/);
    expect(existsSync(join(root, "session", "audio", "01", url.split("/").pop()!))).toBe(true);

    const clip = await call(handler, url);
    expect(clip.status).toBe(200);
    expect(clip.headers.get("content-type")).toBe("audio/wav");
    expect(await clip.text()).toBe("RIFFfake");

    const badClip = await call(handler, "/api/audio/01/..%2f..%2fsecret.txt");
    expect(badClip.status).toBe(404);
  });

  test("on-demand /api/speak cleans Markdown, saves a clip, and serves it", async () => {
    const spoken: string[] = [];
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
      synthesize: async (text) => {
        spoken.push(text);
        return { audio: Buffer.from("RIFFspeak"), mimeType: "audio/wav" };
      },
    });

    const res = await call(handler, "/api/speak", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "01", text: "Explain **side effects** and `run_tests`." }),
    });
    expect(res.status).toBe(200);
    const events = (await res.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(spoken).toEqual(["Explain side effects and run tests."]);
    const audioEvent = events.find((e) => e.type === "audio");
    expect(audioEvent).toBeDefined();
    expect(events.at(-1)?.type).toBe("done");
    const clip = await call(handler, String(audioEvent?.url));
    expect(clip.status).toBe(200);
    expect(await clip.text()).toBe("RIFFspeak");

    expect(
      (
        await call(handler, "/api/speak", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: "99", text: "hello" }),
        })
      ).status,
    ).toBe(404);
    expect((await call(handler, "/api/speak", { method: "POST", body: "{}" })).status).toBe(415);
  });

  test("say:false skips synthesis and audio files", async () => {
    let synthesized = false;
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
      synthesize: async () => {
        synthesized = true;
        return { audio: Buffer.from("x"), mimeType: "audio/wav" };
      },
      createSession: () => fakeSession(["hi"], "hi"),
    });
    const res = await call(handler, "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "01", text: "hello", say: false }),
    });
    const events = (await res.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string });
    expect(events.map((e) => e.type)).toEqual(["text", "done"]);
    expect(synthesized).toBe(false);
    expect(existsSync(join(root, "session", "audio"))).toBe(false);
  });

  test("ignores non-delta events, rejects bad chat payloads, and forwards STT", async () => {
    let transcribed = "";
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      assetsDir,
      transcribe: async (audio, opts) => {
        transcribed = `${Buffer.from(audio).toString("utf8")}:${opts.mimeType}`;
        return { transcript: "hello from voice" };
      },
      createSession: () => fakeSession([], ""),
    });

    expect((await call(handler, "/api/chat", { method: "POST", body: "{}" })).status).toBe(415);
    expect(
      (
        await call(handler, "/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{bad",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(handler, "/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: "01", text: "  ", say: false }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(handler, "/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: "99", text: "hello", say: false }),
        })
      ).status,
    ).toBe(404);

    const stt = await call(handler, "/api/stt", {
      method: "POST",
      headers: { "content-type": "audio/webm;codecs=opus" },
      body: "fake-webm",
    });
    expect(stt.status).toBe(200);
    expect(await stt.text()).toBe("hello from voice");
    expect(transcribed).toBe("fake-webm:audio/webm");
  });
});

describe("speech chunk helpers", () => {
  test("waits for a closing code fence before speaking", () => {
    const open = nextSpeechChunk("Look:\n```js\nconst x = 1;\n", false);
    expect(open.chunk).toBe("");
    expect(open.rest).toContain("const x = 1;");
    const closed = nextSpeechChunk("Look:\n```js\nconst x = 1;\n```\nThen explain. Next.", false);
    expect(closed.chunk).toContain("```");
    expect(closed.chunk).toContain("Then explain.");
    expect(closed.rest.trim()).toBe("Next.");
  });

  test("maps audio MIME types to file extensions", () => {
    expect(audioExt("audio/wav")).toBe("wav");
    expect(audioExt("audio/mpeg")).toBe("mp3");
    expect(audioExt("audio/ogg; codecs=opus")).toBe("ogg");
  });
});

describe("web language picker", () => {
  for (const [language, code, mode] of [
    ["Hinglish", "hi-IN", "codemix"],
    ["Hindi", "hi-IN", "transcribe"],
    ["English", "en-IN", "transcribe"],
  ] as const) {
    test(`${language} controls transcription, tutoring and both playback routes`, async () => {
      const spoken: string[] = [];
      const turns: unknown[] = [];
      const handler = createWebFetchHandler({
        courseRoot: root, modules, config, provider,
        createSession: () => {
          const session = fakeSession([], "");
          session.ask = async (input, preference) => {
            turns.push([input, preference]);
            return "What did you try?";
          };
          return session;
        },
        transcribe: async (_, opts) => {
          expect(opts.languageCode).toBe(code);
          expect(opts.mode).toBe(mode);
          return { transcript: "hello" };
        },
        synthesize: async (_, opts) => {
          spoken.push(opts.languageCode!);
          return { audio: Buffer.from("RIFFclip"), mimeType: "audio/wav" };
        },
      });
      const stt = await call(handler, "/api/stt?language="+language, {method:"POST",body:"audio"});
      expect(await stt.text()).toBe("hello");
      for(const route of ["chat","speak"]){
        const response=await call(handler,"/api/"+route,{
          method:"POST", headers:{"content-type":"application/json"},
          body:JSON.stringify({id:"01",text:"hello",say:true,language}),
        });
        expect(await response.text()).toContain('"type":"audio"');
      }
      expect(turns).toEqual([["hello",language]]);
      expect(spoken).toEqual([code,code]);
    });
  }

  test("rejects unrecognized language instructions", async () => {
    const handler=createWebFetchHandler({courseRoot:root,modules,config,provider});
    for (const path of ["/api/stt?language=unknown","/api/chat","/api/speak"]){
      const res=await call(handler,path,{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({id:"01",text:"hello",language:"unknown"})});
      expect(res.status).toBe(400);
    }
  });

  test("extracts module keyterms and returns Sarvam detection headers", async () => {
    writeFileSync(
      join(root, "modules", "01-demo", "README.md"),
      "# Express App Setup\n\nUse `express()`, `app.post()`, and `res.json()` before `app.listen()`.\n",
    );
    const terms = extractKeyterms(modules[0], root);
    expect(terms).toContain("express");
    expect(terms).toContain("app.post");
    expect(terms).toContain("res.json");
    expect(terms).toContain("app.listen");

    let seenKeyterms: string[] | undefined;
    const handler = createWebFetchHandler({
      courseRoot: root,
      modules,
      config,
      provider,
      transcribe: async (_, opts) => {
        seenKeyterms = opts.keyterms;
        return {
          transcript: "Maine app.post lagaya",
          languageCode: "hi-IN",
          languageProbability: 0.94,
        };
      },
    });
    const res = await call(handler, "/api/stt?language=Hinglish&id=01", {
      method: "POST",
      body: "audio",
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("Maine app.post lagaya");
    expect(seenKeyterms).toEqual(terms);
    expect(res.headers.get("x-sarvam-language")).toBe("hi-IN");
    expect(res.headers.get("x-sarvam-confidence")).toBe("0.94");
    expect(res.headers.get("x-sarvam-keyterms")).toBe(String(terms.length));
  });
});
