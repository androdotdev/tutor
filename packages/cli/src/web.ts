/// <reference types="bun" />
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isLanguage, languages, isSpoiler, resolveCourse, type ModuleDesc } from "@tutor/shared";
import { resolveProvider, type ProviderSelection } from "@tutor/llms";
import {
  createTutorSession,
  loadHistoryFile,
  type TutorSession,
  type TutorSessionOptions,
} from "@tutor/agents";
import {
  markdownToSpeech,
  splitText,
  textToSpeech,
  transcribeAudio,
  type SpeechAudio,
  type SpeechOptions,
  type TranscriptionOptions,
  type TranscriptionResult,
} from "@tutor/voice";
import {
  loadUserConfig,
  resolveTranscribeOptions,
  resolveVoiceOptions,
  type UserConfig,
} from "./config";
import {
  clampTtsText,
  clientIp,
  getOrCreateSessionId,
  HostedRateLimiter,
  resolveHostedLimits,
  sessionCookieHeader,
  type RateLimits,
} from "./hosted";

const API_HEADERS = {
  "content-type": "application/x-ndjson; charset=utf-8",
  "cache-control": "no-store",
};

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const AUDIO_TYPES: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "media-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Locate the built web-app bundle (bundled `dist/web` or workspace `packages/web-app/dist`). */
export function resolveWebAssetsDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.LYCEUM_WEB_DIR?.trim(),
    join(here, "web"),
    join(here, "../../web-app/dist"),
  ].filter((dir): dir is string => Boolean(dir));
  for (const dir of candidates) {
    if (existsSync(join(dir, "index.html"))) return dir;
  }
  return null;
}

/** Only loopback hosts on this server's port, and same-origin browser requests, may connect. */
export function isAllowedRequest(
  host: string | null,
  origin: string | null,
  port: number,
  hosted = false,
  allowedOrigins: string[] = [],
): boolean {
  if (!host) return false;
  if (hosted) {
    if (!origin) return true;
    try {
      const parsed = new URL(origin);
      if (allowedOrigins.length) {
        return allowedOrigins.includes(parsed.origin.toLowerCase());
      }
      return parsed.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }
  const allowed = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!allowed.includes(host.toLowerCase())) return false;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" && allowed.includes(parsed.host.toLowerCase());
  } catch {
    return false;
  }
}

export function audioExt(mimeType: string): string {
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  if (mimeType.includes("ogg") || mimeType.includes("opus")) return "ogg";
  if (mimeType.includes("flac")) return "flac";
  if (mimeType.includes("aac")) return "aac";
  return "wav";
}

/**
 * Extract domain terms (inline code spans and short identifiers) from a
 * module's README to bias Sarvam Saaras v4 recognition toward code vocabulary.
 * Never reads spoiler/solution paths.
 */
export function extractKeyterms(module: ModuleDesc, courseRoot: string, limit = 20): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const clean = raw.trim().replace(/[.,;:!?'"()]+$/g, "").replace(/\(\)$/, "").trim();
    if (clean.length < 2 || clean.length > 32) return;
    if (/^\d+$/.test(clean) || /\s{2,}/.test(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  if (module.readme && !isSpoiler(courseRoot, module.readme)) {
    try {
      const markdown = readFileSync(module.readme, "utf8");
      const withoutFences = markdown.replace(/(?:```|~~~)[\s\S]*?(?:```|~~~)/g, " ");
      for (const match of withoutFences.matchAll(/`([^`\n]+)`/g)) {
        const token = match[1].trim();
        // Skip multi-word commands/sentences longer than a short term.
        if (token.split(/\s+/).length <= 2) add(token);
        if (terms.length >= limit) return terms;
      }
    } catch {
      /* unreadable readme; fall back to title terms */
    }
  }

  for (const word of module.title.split(/[^A-Za-z0-9_./-]+/)) {
    if (word.length >= 3) add(word);
    if (terms.length >= limit) break;
  }
  return terms;
}

/** Take one complete sentence / paragraph from a streaming reply, keeping code fences intact. */
export function nextSpeechChunk(buffer: string, flush: boolean): { chunk: string; rest: string } {
  if (!buffer) return { chunk: "", rest: "" };
  if (!flush && (buffer.match(/```/g)?.length ?? 0) % 2 === 1) return { chunk: "", rest: buffer };
  if (flush) return { chunk: buffer, rest: "" };
  const boundary = /[.!?।](?:["'”’)*_`)\]]*)\s+|\n{2,}/.exec(buffer);
  if (!boundary) {
    if (buffer.length > 600) {
      const ws = buffer.lastIndexOf(" ");
      if (ws > 0) return { chunk: buffer.slice(0, ws), rest: buffer.slice(ws + 1) };
    }
    return { chunk: "", rest: buffer };
  }
  return {
    chunk: buffer.slice(0, boundary.index + boundary[0].length).trim(),
    rest: buffer.slice(boundary.index + boundary[0].length),
  };
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function serveAsset(assetsDir: string, pathname: string): Response {
  const decoded = safeDecode(pathname);
  if (decoded === null || decoded.includes("\0")) return new Response("not found", { status: 404 });
  const rel = decoded === "/" ? "/index.html" : decoded;
  const root = resolve(assetsDir);
  const target = resolve(root, `.${rel.startsWith("/") ? rel : `/${rel}`}`);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    return new Response("not found", { status: 404 });
  }
  try {
    if (!statSync(target).isFile()) return new Response("not found", { status: 404 });
  } catch {
    return new Response("not found", { status: 404 });
  }

  const ext = extname(target).toLowerCase();
  const headers: Record<string, string> = {
    "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
    "cache-control": ext === ".html" ? "no-store" : "private, max-age=3600",
  };
  if (ext === ".html") headers["content-security-policy"] = CSP;
  return new Response(Bun.file(target), { headers });
}

export interface WebAppOptions {
  courseRoot: string;
  modules: ModuleDesc[];
  config: UserConfig;
  provider: ProviderSelection;
  assetsDir?: string | null;
  port?: number;
  /** Enable hosted demo mode (per-visitor sessions, rate limits, non-loopback hosts). */
  hosted?: boolean;
  /** Optional explicit allowed origins in hosted mode. */
  allowedOrigins?: string[];
  /** Override hosted rate limits (tests). */
  limits?: RateLimits;
  /** Injectable for tests. */
  createSession?: (opts: TutorSessionOptions) => TutorSession;
  synthesize?: (text: string, opts: SpeechOptions) => Promise<SpeechAudio>;
  transcribe?: (
    audio: Uint8Array,
    opts: TranscriptionOptions,
  ) => Promise<TranscriptionResult>;
}

/** Build the Bun fetch handler for the local web GUI (pure, testable boundary). */
export function createWebFetchHandler(options: WebAppOptions) {
  const { courseRoot, modules, config, provider } = options;
  const assetsDir = options.assetsDir ?? null;
  const port = options.port ?? 4321;
  const hosted = options.hosted ?? process.env.LYCEUM_HOSTED === "1";
  const allowedOrigins = (
    options.allowedOrigins ??
    (process.env.LYCEUM_ALLOWED_ORIGINS?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) ?? [])
  );
  const limits = options.limits ?? resolveHostedLimits();
  const limiter = hosted ? new HostedRateLimiter(limits) : null;
  const makeSession = options.createSession ?? createTutorSession;
  const synthesize = options.synthesize ?? textToSpeech;
  const transcribe = options.transcribe ?? transcribeAudio;
  const sessions = new Map<string, TutorSession>();
  let audioSeq = 0;

  const findModule = (id: string): ModuleDesc | undefined => modules.find((m) => m.id === id);

  const sessionBaseDir = (sid: string | null) =>
    sid ? join(courseRoot, "session", sid) : join(courseRoot, "session");

  const withCookie = (res: Response, sid: string | null, isNew: boolean): Response => {
    if (!sid || !isNew) return res;
    const headers = new Headers(res.headers);
    headers.append("set-cookie", sessionCookieHeader(sid));
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (!isAllowedRequest(req.headers.get("host"), req.headers.get("origin"), port, hosted, allowedOrigins)) {
      return new Response("forbidden", { status: 403 });
    }
    const visitor = hosted ? getOrCreateSessionId(req) : { id: "", isNew: false };
    const sid = hosted ? visitor.id : null;
    const reply = (res: Response) => withCookie(res, sid, visitor.isNew);

    // Static web-app bundle (everything that is not /api).
    if (!url.pathname.startsWith("/api/")) {
      if (req.method !== "GET") return reply(new Response("not found", { status: 404 }));
      if (!assetsDir) return reply(new Response("web UI assets not found — run the build", { status: 503 }));
      return reply(serveAsset(assetsDir, url.pathname));
    }

    if (req.method === "GET" && url.pathname === "/api/modules") {
      return reply(Response.json(modules.map(({ id, title }) => ({ id, title }))));
    }

    const notesMatch = /^\/api\/modules\/([^/]+)\/notes$/.exec(url.pathname);
    if (req.method === "GET" && notesMatch) {
      const moduleId = safeDecode(notesMatch[1]);
      const module = moduleId === null ? undefined : findModule(moduleId);
      if (!module) return new Response("not found", { status: 404 });
      let markdown = "";
      if (module.readme && !isSpoiler(courseRoot, module.readme)) {
        try {
          markdown = readFileSync(module.readme, "utf8");
        } catch {
          markdown = "";
        }
      }
      return reply(Response.json({ id: module.id, title: module.title, markdown }));
    }

    const historyMatch = /^\/api\/modules\/([^/]+)\/history$/.exec(url.pathname);
    if (req.method === "GET" && historyMatch) {
      const moduleId = safeDecode(historyMatch[1]);
      const module = moduleId === null ? undefined : findModule(moduleId);
      if (!module) return new Response("not found", { status: 404 });
      const turns = loadHistoryFile(join(sessionBaseDir(sid), `${module.id}.json`));
      return reply(Response.json(turns));
    }

    const audioMatch = /^\/api\/audio\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (req.method === "GET" && audioMatch) {
      const moduleId = safeDecode(audioMatch[1]);
      const file = safeDecode(audioMatch[2]);
      const module = moduleId === null ? undefined : findModule(moduleId);
      if (
        !module ||
        file === null ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file) ||
        file.includes("..")
      ) {
        return new Response("not found", { status: 404 });
      }
      const path = join(sessionBaseDir(sid), "audio", module.id, file);
      if (!existsSync(path)) return new Response("not found", { status: 404 });
      return reply(
        new Response(Bun.file(path), {
          headers: {
            "content-type": AUDIO_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
            "cache-control": "private, max-age=3600",
          },
        }),
      );
    }

    if (req.method === "POST" && url.pathname === "/api/stt") {
      try {
        if (limiter) {
          const decision = limiter.take(clientIp(req), "stt");
          if (!decision.ok) return reply(new Response(decision.message, { status: 429 }));
        }
        const language = url.searchParams.get("language");
        if (language !== null && !isLanguage(language)) return new Response("unknown language", { status: 400 });
        const moduleId = url.searchParams.get("id");
        const activeModule = moduleId ? findModule(moduleId) : undefined;
        const keyterms = activeModule ? extractKeyterms(activeModule, courseRoot) : [];
        const audio = new Uint8Array(await req.arrayBuffer());
        if (!audio.length) return new Response("empty audio", { status: 400 });
        const contentType = (req.headers.get("content-type") ?? "audio/webm").split(";")[0]?.trim();
        const result = await transcribe(audio, {
          ...resolveTranscribeOptions(config),
          ...(language ? { mode: languages[language].mode, languageCode: languages[language].code } : {}),
          ...(keyterms.length ? { keyterms } : {}),
          filename: "clip.webm",
          mimeType: contentType || "audio/webm",
        });
        const headers = new Headers({ "content-type": "text/plain; charset=utf-8" });
        if (result.languageCode) headers.set("x-sarvam-language", result.languageCode);
        if (typeof result.languageProbability === "number") {
          headers.set("x-sarvam-confidence", String(result.languageProbability));
        }
        if (keyterms.length) headers.set("x-sarvam-keyterms", String(keyterms.length));
        return reply(new Response(result.transcript, { headers }));
      } catch (err) {
        return reply(new Response((err as Error).message, { status: 502 }));
      }
    }

    if (req.method === "POST" && url.pathname === "/api/speak") {
      if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
        return new Response("expected application/json", { status: 415 });
      }
      let payload: unknown;
      try {
        payload = await req.json();
      } catch {
        return new Response("bad request", { status: 400 });
      }
      const { id, text, languageCode, language } = (payload ?? {}) as {
        id?: unknown;
        text?: unknown;
        languageCode?: unknown;
        language?: unknown;
      };
      if (language !== undefined && !isLanguage(language)) return new Response("unknown language", { status: 400 });
      if (typeof id !== "string" || typeof text !== "string" || !text.trim()) {
        return new Response("bad request", { status: 400 });
      }
      const module = findModule(id);
      if (!module) return new Response("module not found", { status: 404 });

      if (limiter) {
        const decision = limiter.take(clientIp(req), "speak");
        if (!decision.ok) return reply(new Response(decision.message, { status: 429 }));
      }
      const speechOptions = resolveVoiceOptions(config);
      if (language) {
        speechOptions.languageCode = languages[language].code;
      } else if (typeof languageCode === "string" && languageCode.trim()) {
        speechOptions.languageCode = languageCode.trim();
      }
      const rawSpeech = markdownToSpeech(text);
      const chunks = splitText(hosted ? clampTtsText(rawSpeech, limits.ttsMaxChars) : rawSpeech);
      const audioDir = join(sessionBaseDir(sid), "audio", module.id);
      mkdirSync(audioDir, { recursive: true });
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(out) {
          const send = (event: unknown) => {
            try {
              out.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
            } catch {
              /* tab closed */
            }
          };
          try {
            for (const chunk of chunks) {
              const audio = await synthesize(chunk, speechOptions);
              const filename = `${Date.now()}-${++audioSeq}.${audioExt(audio.mimeType)}`;
              writeFileSync(join(audioDir, filename), audio.audio);
              send({
                type: "audio",
                url: `/api/audio/${encodeURIComponent(module.id)}/${filename}`,
                mimeType: audio.mimeType,
              });
            }
          } catch (err) {
            send({ type: "voice-error", message: (err as Error).message });
          }
          send({ type: "done" });
          try {
            out.close();
          } catch {
            /* already closed */
          }
        },
      });
      return new Response(stream, { headers: API_HEADERS });
    }

    if (req.method === "POST" && url.pathname === "/api/chat") {
      if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
        return new Response("expected application/json", { status: 415 });
      }
      let payload: unknown;
      try {
        payload = await req.json();
      } catch {
        return new Response("bad request", { status: 400 });
      }
      const { id, text, say, languageCode, language } = (payload ?? {}) as {
        id?: unknown;
        text?: unknown;
        say?: unknown;
        languageCode?: unknown;
        language?: unknown;
      };
      if (language !== undefined && !isLanguage(language)) return new Response("unknown language", { status: 400 });
      if (typeof id !== "string" || typeof text !== "string" || !text.trim()) {
        return new Response("bad request", { status: 400 });
      }
      const module = findModule(id);
      if (!module) return new Response("module not found", { status: 404 });
      const wantVoice = say === true;
      if (limiter) {
        const decision = limiter.take(clientIp(req), "chat");
        if (!decision.ok) return reply(new Response(decision.message, { status: 429 }));
      }

      const sessionKey = sid ? `${sid}:${module.id}` : module.id;
      let session = sessions.get(sessionKey);
      if (!session) {
        try {
          session = makeSession({
            courseRoot,
            modules,
            module,
            provider,
            userPrompt: config.systemPrompt,
            skillsDir: config.skillsDir,
            historyFile: join(sessionBaseDir(sid), `${module.id}.json`),
          });
        } catch (err) {
          return reply(new Response((err as Error).message, { status: 502 }));
        }
        sessions.set(sessionKey, session);
      }
      const current = session;

      const encoder = new TextEncoder();
      const speechOptions = resolveVoiceOptions(config);
      if (language) {
        speechOptions.languageCode = languages[language].code;
      } else if (typeof languageCode === "string" && languageCode.trim()) {
        speechOptions.languageCode = languageCode.trim();
      }
      const audioDir = join(sessionBaseDir(sid), "audio", module.id);
      if (wantVoice) mkdirSync(audioDir, { recursive: true });
      let ttsCharsUsed = 0;

      const body = new ReadableStream<Uint8Array>({
        async start(out) {
          const send = (event: unknown) => {
            try {
              out.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
            } catch {
              /* tab closed */
            }
          };
          const queue: string[] = [];
          let pumping = false;
          let voiceFailed = false;
          let askFinished = false;
          let closed = false;
          let buffer = "";
          let sawDelta = false;
          let off: () => void = () => {};

          const close = () => {
            if (closed) return;
            closed = true;
            off();
            try {
              out.close();
            } catch {
              /* already closed */
            }
          };
          const maybeClose = () => {
            if (askFinished && !pumping && !queue.length) close();
          };
          const pump = async () => {
            if (pumping) return;
            pumping = true;
            while (queue.length && !voiceFailed) {
              const chunk = queue.shift()!;
              try {
                const audio = await synthesize(chunk, speechOptions);
                const filename = `${Date.now()}-${++audioSeq}.${audioExt(audio.mimeType)}`;
                writeFileSync(join(audioDir, filename), audio.audio);
                send({
                  type: "audio",
                  url: `/api/audio/${encodeURIComponent(module.id)}/${filename}`,
                  mimeType: audio.mimeType,
                });
              } catch (err) {
                voiceFailed = true;
                queue.length = 0;
                send({ type: "voice-error", message: (err as Error).message });
              }
            }
            pumping = false;
            maybeClose();
          };
          const enqueue = (raw: string) => {
            if (!wantVoice || voiceFailed) return;
            const clean = markdownToSpeech(raw).trim();
            if (!clean) return;
            const remaining = hosted ? limits.ttsMaxChars - ttsCharsUsed : clean.length;
            if (remaining <= 0) return;
            const bounded = hosted ? clampTtsText(clean, remaining) : clean;
            if (!bounded) return;
            ttsCharsUsed += bounded.length;
            for (const part of splitText(bounded)) queue.push(part);
            void pump();
          };

          off = current.subscribe((event) => {
            if (event.type !== "assistant-text-delta") return;
            sawDelta = true;
            send({ type: "text", text: event.text });
            if (!wantVoice) return;
            buffer += event.text;
            for (;;) {
              const { chunk, rest } = nextSpeechChunk(buffer, false);
              if (!chunk) break;
              buffer = rest;
              enqueue(chunk);
            }
          });

          try {
            const reply = await current.ask(text, language);
            if (wantVoice) {
              if (!sawDelta && reply.trim()) enqueue(reply);
              if (buffer.trim()) enqueue(buffer);
              buffer = "";
            }
            send({ type: "done" });
          } catch (err) {
            send({ type: "error", message: (err as Error).message });
          }
          askFinished = true;
          maybeClose();
        },
      });

      return new Response(body, { headers: API_HEADERS });
    }

    return new Response("not found", { status: 404 });
  };
}

export async function runWeb(courseRoot: string, port = 4321): Promise<void> {
  const hosted = process.env.LYCEUM_HOSTED === "1";
  const resolvedPort = Number.parseInt(process.env.PORT ?? "", 10) || port;
  const hostname = process.env.LYCEUM_HOST?.trim() || (hosted ? "0.0.0.0" : "127.0.0.1");
  const config = loadUserConfig();
  const provider = resolveProvider(config.provider);
  if (!provider) throw new Error("no LLM provider configured: run lyceum setup");
  const modules = await resolveCourse(courseRoot);
  if (!modules.length) throw new Error(`no modules found under ${courseRoot}/modules`);
  const assetsDir = resolveWebAssetsDir();
  if (!assetsDir) {
    throw new Error("web UI assets not found: run `bun run build` (or set LYCEUM_WEB_DIR)");
  }

  // Bind loopback only by default; hosted mode explicitly opts into 0.0.0.0 + rate limits.
  Bun.serve({
    hostname,
    port: resolvedPort,
    idleTimeout: 255,
    fetch: createWebFetchHandler({
      courseRoot,
      modules,
      config,
      provider,
      assetsDir,
      port: resolvedPort,
      hosted,
    }),
  });
  console.log(`lyceum web${hosted ? " (hosted)" : ""}: http://${hostname}:${resolvedPort}  (Ctrl+C to stop)`);
}
