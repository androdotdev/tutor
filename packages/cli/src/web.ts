/// <reference types="bun" />
import { join } from "node:path";
import { resolveCourse } from "@tutor/shared";
import { resolveProvider } from "@tutor/llms";
import { createTutorSession, type TutorSession } from "@tutor/agents";
import { speak, transcribeAudio } from "@tutor/voice";
import { loadUserConfig, resolveTranscribeOptions, resolveVoiceOptions } from "./config";

const PAGE = `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>lyceum</title>
<style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:16px}
#log p{white-space:pre-wrap}form{display:flex;gap:8px}#q{flex:1;padding:8px}
</style>
<h1>lyceum</h1>
<select id="mod"></select> <label><input type="checkbox" id="say"> speak replies</label>
<div id="log"></div>
<form id="f"><input id="q" placeholder="what did you try?" autocomplete="off"><button type="button" id="mic">mic</button><button>send</button></form>
<script>
const $ = (id) => document.getElementById(id);
const line = (t) => { const p = document.createElement("p"); p.textContent = t; $("log").append(p); return p; };
fetch("/api/modules").then(r => r.json()).then(ms => ms.forEach(m => $("mod").add(new Option(m.title, m.id))));
$("mod").onchange = () => $("log").replaceChildren();
let busy = false;
$("f").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("q").value.trim();
  if (!text || busy) return;
  busy = true; $("q").value = ""; line("you: " + text);
  const out = line("tutor: ");
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: $("mod").value, text, say: $("say").checked }) });
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) { const { value, done } = await reader.read(); if (done) break; out.textContent += value; }
  } catch (err) { out.textContent += err.message; }
  busy = false;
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
    if (r.ok) $("q").value = await r.text(); else line(await r.text());
  };
  rec.start(); $("mic").textContent = "stop";
  setTimeout(() => rec.state === "recording" && rec.stop(), 29000);
};
</script>`;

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

      if (req.method === "POST" && url.pathname === "/api/stt") {
        try {
          const audio = new Uint8Array(await req.arrayBuffer());
          const result = await transcribeAudio(audio, { ...resolveTranscribeOptions(config), filename: "clip.webm", mimeType: "audio/webm" });
          return new Response(result.transcript);
        } catch (err) {
          return new Response((err as Error).message, { status: 502 });
        }
      }

      if (req.method === "POST" && url.pathname === "/api/chat" && req.headers.get("content-type") === "application/json") {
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
        const body = new ReadableStream({
          async start(out) {
            const send = (s: string) => { try { out.enqueue(encoder.encode(s)); } catch { /* tab closed */ } };
            const off = current.subscribe((e) => { if (e.type === "assistant-text-delta") send(e.text); });
            try {
              const reply = await current.ask(text);
              if (say) void speak(reply, resolveVoiceOptions(config)).catch((err) => console.error(err.message));
            } catch (err) {
              send(`[error] ${(err as Error).message}`);
            } finally {
              off();
              try { out.close(); } catch { /* already closed */ }
            }
          },
        });
        return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      return new Response("not found", { status: 404 });
    },
  });
  console.log(`lyceum web: http://localhost:${port}  (Ctrl+C to stop)`);
}
