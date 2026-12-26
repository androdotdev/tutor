/// <reference types="bun" />
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { resolveCourse } from "@tutor/shared";
import { resolveProvider } from "@tutor/llms";
import { createTutorSession, type TutorSession } from "@tutor/agents";
import { markdownToSpeech, splitText, textToSpeech, transcribeAudio } from "@tutor/voice";
import { loadUserConfig, resolveTranscribeOptions, resolveVoiceOptions } from "./config";

const PAGE = `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>lyceum</title>
<style>
:root{color-scheme:light dark}
body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:16px}
.msg{margin:10px 0}
.body{white-space:pre-wrap}
.who{font-weight:600}
.thinking{opacity:.65;animation:pulse 1s ease-in-out infinite}
@keyframes pulse{50%{opacity:.35}}
.body code{font-family:ui-monospace,monospace;background:rgba(127,127,127,.18);padding:1px 4px;border-radius:4px}
.body .codeblock{display:block;white-space:pre-wrap;background:rgba(127,127,127,.18);padding:8px;border-radius:6px;margin:6px 0}
.body .codeblock code{background:none;padding:0}
form{display:flex;gap:8px;position:sticky;bottom:0;background:Canvas;padding:8px 0}
#q{flex:1;padding:8px}
button{padding:8px 12px;cursor:pointer}
button:disabled{cursor:default;opacity:.5}
.voice{display:flex;gap:8px;margin-top:4px}
.voice button{font-size:12px;padding:4px 8px}
</style>
<h1>lyceum</h1>
<select id="mod"></select> <label><input type="checkbox" id="say"> speak replies</label>
<div id="log"></div>
<form id="f"><input id="q" placeholder="what did you try?" autocomplete="off"><button type="button" id="mic">mic</button><button id="send">send</button></form>
<script>
const $ = (id) => document.getElementById(id);
function escapeHtml(s) {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}
function renderMarkdown(text) {
  const blocks = [];
  let html = escapeHtml(text).replace(/\`\`\`([a-zA-Z0-9_+-]*)\\n?([\\s\\S]*?)\`\`\`/g, (_, lang, code) => {
    const i = blocks.push('<span class="codeblock"><code>' + code.replace(/\\n$/, "") + "</code></span>") - 1;
    return "@@CODEBLOCK" + i + "@@";
  });
  html = html
    .replace(/\`([^\`\\n]+)\`/g, "<code>$1</code>")
    .replace(/\\*\\*([^*\\n]+)\\*\\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\\*([^*\\n]+)\\*/g, "$1<em>$2</em>")
    .replace(/^#{1,6}\\s+(.+)$/gm, "<strong>$1</strong>")
    .replace(/^\\s*[-*+]\\s+(.+)$/gm, "• $1")
    .replace(/\\[([^\\]]+)\\]\\(([^)\\s]+)\\)/g, "$1");
  return html.replace(/@@CODEBLOCK(\\d+)@@/g, (_, i) => blocks[+i]);
}
function addMsg(who, text) {
  const wrap = document.createElement("div");
  wrap.className = "msg";
  const line = document.createElement("div");
  const label = document.createElement("span");
  label.className = "who";
  label.textContent = who + ": ";
  const body = document.createElement("span");
  body.className = "body";
  body.textContent = text;
  line.append(label, body);
  wrap.append(line);
  $("log").append(wrap);
  return { p: wrap, wrap, body };
}
fetch("/api/modules").then(r => r.json()).then(ms => ms.forEach(m => $("mod").add(new Option(m.title, m.id))));
$("mod").onchange = () => $("log").replaceChildren();
let busy = false;
let requestSeq = 0;
function playClips(clips) {
  let i = 0;
  const next = () => {
    if (i >= clips.length) return;
    const a = new Audio(clips[i++]);
    a.onended = next;
    a.onerror = next;
    a.play().catch(next);
  };
  next();
}
$("f").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("q").value.trim();
  if (!text || busy) return;
  const reqId = ++requestSeq;
  const wantVoice = $("say").checked;
  const finishUi = () => {
    if (reqId !== requestSeq) return;
    busy = false; $("send").disabled = false; $("mod").disabled = false;
  };
  busy = true; $("q").value = ""; $("send").disabled = true; $("mod").disabled = true;
  addMsg("you", text);
  const msg = addMsg("tutor", "thinking…");
  msg.wrap.classList.add("thinking");
  const clips = [];
  const audioQueue = [];
  let audioBusy = false;
  let firstText = true;
  let rawText = "";
  const render = () => {
    const text = rawText.replace(/^\\s+/, "").replace(/\\s+$/, "");
    if (!text) return;
    if (firstText) { firstText = false; msg.wrap.classList.remove("thinking"); }
    msg.body.innerHTML = renderMarkdown(text);
  };
  function pumpAudio() {
    if (audioBusy || !audioQueue.length) return;
    audioBusy = true;
    const a = new Audio(audioQueue.shift());
    const next = () => { audioBusy = false; pumpAudio(); };
    a.onended = next; a.onerror = next;
    a.play().catch(next);
  }
  function ensureReplay() {
    if (msg.wrap.querySelector(".voice")) return;
    const wrap = document.createElement("div");
    wrap.className = "voice";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "replay voice";
    btn.onclick = () => playClips(clips);
    wrap.append(btn);
    msg.wrap.append(wrap);
  }
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: $("mod").value, text, say: wantVoice }) });
    if (!r.ok || !r.body) throw new Error((await r.text()) || ("HTTP " + r.status));
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    let voiceNote = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl;
      while ((nl = buf.indexOf("\\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === "text") {
          rawText += ev.text;
          render();
        } else if (ev.type === "audio") {
          clips.push(ev.url);
          ensureReplay();
          if (wantVoice) { audioQueue.push(ev.url); pumpAudio(); }
        } else if (ev.type === "voice-error") {
          voiceNote = ev.message;
        } else if (ev.type === "error") {
          throw new Error(ev.message);
        } else if (ev.type === "done") {
          finishUi();
        }
      }
    }
    if (firstText) { msg.body.textContent = "(no reply)"; msg.wrap.classList.remove("thinking"); }
    if (voiceNote) addMsg("note", "voice error: " + voiceNote);
  } catch (err) {
    msg.wrap.classList.remove("thinking");
    if (firstText) { msg.body.textContent = ""; firstText = false; }
    msg.body.textContent += (msg.body.textContent ? "\\n" : "") + "error: " + err.message;
  } finally {
    finishUi();
  }
};
let rec;
$("mic").onclick = async () => {
  if (rec?.state === "recording") return rec.stop();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const parts = [];
  rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach(t => t.stop()); $("mic").textContent = "mic";
    const r = await fetch("/api/stt", { method: "POST", headers: { "content-type": "audio/webm" }, body: new Blob(parts) });
    if (r.ok) $("q").value = await r.text(); else addMsg("note", await r.text());
  };
  rec.start(); $("mic").textContent = "stop";
  setTimeout(() => rec.state === "recording" && rec.stop(), 29000);
};
</script>`;

const AUDIO_TYPES: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
};

function audioExt(mimeType: string): string {
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  if (mimeType.includes("ogg") || mimeType.includes("opus")) return "ogg";
  if (mimeType.includes("flac")) return "flac";
  if (mimeType.includes("aac")) return "aac";
  return "wav";
}

/** Take one complete sentence / paragraph from a streaming reply, keeping code fences intact. */
function nextSpeechChunk(buffer: string, flush: boolean): { chunk: string; rest: string } {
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

export async function runWeb(courseRoot: string, port = 4321): Promise<void> {
  const config = loadUserConfig();
  const provider = resolveProvider(config.provider);
  if (!provider) throw new Error("no LLM provider configured: run lyceum setup");
  const modules = await resolveCourse(courseRoot);
  if (!modules.length) throw new Error(`no modules found under ${courseRoot}/modules`);
  const sessions = new Map<string, TutorSession>();
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];

  Bun.serve({
    hostname: "127.0.0.1", // never expose this: the tutor can run code on this machine
    port,
    idleTimeout: 255,
    async fetch(req) {
      const url = new URL(req.url);
      const origin = req.headers.get("origin");
      // Block other websites from reaching this server through your browser.
      if (!hosts.includes(req.headers.get("host") ?? "") || (origin && !hosts.includes(origin.replace("http://", "")))) {
        return new Response("forbidden", { status: 403 });
      }
      if (url.pathname === "/") return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
      if (url.pathname === "/api/modules") return Response.json(modules.map(({ id, title }) => ({ id, title })));

      if (req.method === "GET" && url.pathname.startsWith("/api/audio/")) {
        const parts = url.pathname.split("/");
        const moduleId = decodeURIComponent(parts[3] ?? "");
        const file = decodeURIComponent(parts[4] ?? "");
        if (!modules.some((m) => m.id === moduleId) || !/^[A-Za-z0-9._-]+$/.test(file)) {
          return new Response("not found", { status: 404 });
        }
        const path = join(courseRoot, "session", "audio", moduleId, file);
        if (!existsSync(path)) return new Response("not found", { status: 404 });
        return new Response(Bun.file(path), {
          headers: {
            "content-type": AUDIO_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
            "cache-control": "private, max-age=3600",
          },
        });
      }

      if (req.method === "POST" && url.pathname === "/api/stt") {
        try {
          const audio = new Uint8Array(await req.arrayBuffer());
          const result = await transcribeAudio(audio, { ...resolveTranscribeOptions(config), filename: "clip.webm", mimeType: "audio/webm" });
          return new Response(result.transcript);
        } catch (err) {
          return new Response((err as Error).message, { status: 502 });
        }
      }

      if (req.method === "POST" && url.pathname === "/api/chat" && (req.headers.get("content-type") ?? "").startsWith("application/json")) {
        const { id, text, say } = (await req.json()) as { id: string; text: string; say?: boolean };
        const module = modules.find((m) => m.id === id);
        if (!module || !text) return new Response("bad request", { status: 400 });
        let session = sessions.get(id);
        if (!session) {
          session = createTutorSession({
            courseRoot, modules, module, provider,
            userPrompt: config.systemPrompt,
            skillsDir: config.skillsDir,
            historyFile: join(courseRoot, "session", `${module.id}.json`),
          });
          sessions.set(id, session);
        }
        const current = session;
        const encoder = new TextEncoder();
        const speechOptions = resolveVoiceOptions(config);
        const audioDir = join(courseRoot, "session", "audio", module.id);
        if (say) mkdirSync(audioDir, { recursive: true });
        const body = new ReadableStream({
          async start(out) {
            const send = (event: unknown) => {
              try { out.enqueue(encoder.encode(JSON.stringify(event) + "\n")); } catch { /* tab closed */ }
            };
            const queue: string[] = [];
            let pumping = false;
            let voiceFailed = false;
            let askFinished = false;
            let closed = false;
            let seq = 0;
            let buffer = "";
            let sawDelta = false;
            let off: () => void = () => {};
            const close = () => {
              if (closed) return;
              closed = true;
              off();
              try { out.close(); } catch { /* already closed */ }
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
                  const audio = await textToSpeech(chunk, speechOptions);
                  const filename = `${Date.now()}-${++seq}.${audioExt(audio.mimeType)}`;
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
              if (!say || voiceFailed) return;
              const clean = markdownToSpeech(raw).trim();
              if (!clean) return;
              for (const part of splitText(clean)) queue.push(part);
              void pump();
            };
            off = current.subscribe((e) => {
              if (e.type !== "assistant-text-delta") return;
              sawDelta = true;
              send({ type: "text", text: e.text });
              if (!say) return;
              buffer += e.text;
              for (;;) {
                const { chunk, rest } = nextSpeechChunk(buffer, false);
                if (!chunk) break;
                buffer = rest;
                enqueue(chunk);
              }
            });
            try {
              const reply = await current.ask(text);
              if (say) {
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
        return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8" } });
      }
      return new Response("not found", { status: 404 });
    },
  });
  console.log(`lyceum web: http://localhost:${port}  (Ctrl+C to stop)`);
}
