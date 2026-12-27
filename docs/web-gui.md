# Lyceum web GUI — plan

Status: **Phases 1–2 done.** The local server lives in `packages/cli/src/web.ts`
with route/stream tests in `packages/cli/test/web.test.ts`; the React + Vite
client lives in `packages/web-app/` with markdown/stream tests. `bun run build`
builds the app and copies it to `packages/cli/dist/web`, so `lyceum web` works
from the built CLI bundle. This document captures the UX, decisions, and
remaining phases.

## Goal

Ship `lyceum web`: a **local-first, privacy-by-default** browser client for
Lyceum, served from the user's machine. No hosting, no accounts, no cloud
database, no telemetry.

The web GUI is another client of the existing engine — not a replacement for
the TUI and not a new agent loop.

## Non-goals

- Hosting a public Lyceum service.
- Exposing provider keys, course files, or solutions to the browser.
- Rebuilding the pi agent loop or course-builder pipeline.
- Reusing OpenCode's web UI (its client is coupled to OpenCode's server/API).
- RAG / embeddings for now; module files and session history are small and
  local.

## Current draft: what to keep

The draft inline page is the UX prototype. Keep these behaviours:

### Core UX

- `lyceum web [--port 4321]` starts a local server bound to `127.0.0.1`.
- Module picker populated from `resolveCourse`.
- Chat input + send, with one session per module.
- Mic button records browser audio and sends it to Sarvam STT; transcript goes
  into the input box.
- "speak replies" toggle synthesizes tutor replies via Sarvam TTS.
- Reuses `TutorSession`, provider config, module README/exercise context,
  spoiler gates, `run_tests`, and `session/<module>.json` history.

### Features added on top of the draft

- `thinking…` loading state until first text delta; controls disabled while a
  reply is active.
- Streaming tutor text over NDJSON events.
- Safe basic Markdown rendering: bold, italic, inline code, code blocks,
  headings, bullets, links. Raw `**`/backticks do not show.
- Markdown-to-speech hygiene (`markdownToSpeech`): strips emphasis/backticks,
  replaces fenced code with "Code example." before TTS (applies to TUI too).
- Sentence-chunked TTS: completed sentences are synthesized while the reply
  continues streaming, so audio can start before the full answer finishes.
- Audio clips saved under `session/audio/<module-id>/` and served via
  `GET /api/audio/<module-id>/<file>`.
- Per-reply `replay voice` button; audio persists across server restarts.
- Race-safe submit handling when audio events continue after `done`.

## Architecture

```text
Browser (React app, built static assets)
   │  HTTP + NDJSON/SSE stream
   ▼
Lyceum local server (Bun.serve, 127.0.0.1 only)
   │  in-process
   ├─ @tutor/agents    TutorSession / course builder / plan checkpoints
   ├─ @tutor/core      tools, spoiler gates, run_tests
   ├─ @tutor/voice     Sarvam TTS / STT / speech cleaning
   └─ files            modules/, session/<module>.json, session/audio/
```

### Server responsibilities

The server is the trusted boundary. It owns:

- provider resolution and API keys (never sent to the browser)
- session creation and in-memory `TutorSession` cache
- spoiler gates and tool execution (`read_file`, `grep`, `run_tests`)
- TTS/STT calls to Sarvam
- writing/reading session history and audio files
- looping back only loopback-bound requests with strict Host/Origin checks

### Browser responsibilities

The browser is a thin client:

- module list, notes panel, chat transcript, composer
- streaming markdown rendering + thinking state
- audio playback queue and replay controls
- language/voice controls
- recording via `MediaRecorder` and uploading to `/api/stt`

### Package layout

The marketing/landing page stays separate from the local app UI.

```text
packages/cli/src/web.ts    thin server adapter (Bun.serve) + route guards/streaming
packages/cli/dist/web/     built GUI assets copied by the CLI build
packages/web-app/          local GUI React + Vite app (built to dist/)
packages/web/              landing page (existing)
```

Build/deploy notes (implemented):

- `packages/cli`'s `build` script runs the `packages/web-app` Vite build, then
  `tsup` bundles the CLI and copies `web-app/dist` to `packages/cli/dist/web`.
- `resolveWebAssetsDir()` checks `$LYCEUM_WEB_DIR`, the bundled `dist/web`
  directory, and the workspace `packages/web-app/dist` (for running from
  source). `lyceum web` fails with a clear message if assets are missing.
- The CLI bundle stays self-contained; the web app is static JS/CSS/HTML.

## API

The inline prototype's endpoints are now a small, typed surface in
`createWebFetchHandler()` (injectable for tests):

| Endpoint | Purpose |
| --- | --- |
| `GET /` + assets | serve app shell / static files |
| `GET /api/modules` | list `{ id, title }` |
| `GET /api/modules/:id/notes` | module README (spoiler-checked) for notes panel |
| `GET /api/modules/:id/history` | saved transcript turns for the module |
| `POST /api/chat` | send `{ id, text, say, language?, languageCode? }`; NDJSON stream |
| `GET /api/audio/:moduleId/:file` | serve saved TTS clips |
| `POST /api/stt?language=Hinglish` | transcribe uploaded audio |
| `POST /api/build` (later) | clarify/research/plan/author/resume from the browser |

### Chat event stream

`POST /api/chat` returns `application/x-ndjson` with one JSON object per line:

```json
{"type":"text","text":"..."}
{"type":"audio","url":"/api/audio/01/....wav","mimeType":"audio/wav"}
{"type":"voice-error","message":"..."}
{"type":"error","message":"..."}
{"type":"done"}
```

Keep `text` deltas incremental. `done` marks the written reply complete; audio
events may still arrive while TTS finishes. The browser queues clips in order,
auto-plays when `say` was requested, and keeps clips for replay.

## Security and privacy

- Bind `127.0.0.1`, never `0.0.0.0` by default.
- Validate `Host` and `Origin` against the local host/port; reject other origins
  (`403`).
- Never expose provider keys or `solutions/` content via API (notes endpoint
  reads only the module README and applies the spoiler check).
- Static asset route blocks path traversal; audio file route validates module id
  + filename and serves only from `session/audio/<module-id>/`.
- Strict CSP on the app shell (`default-src 'self'`, no remote scripts/media).
- Future hardening: per-launch token/pairing link (similar to OpenCode
  `opencode pair`) and explicit opt-in for any remote/tunnel mode.
- No telemetry. Session history and audio remain on disk locally.

## Voice and language design

### Current draft behaviour

- `markdownToSpeech()` cleans tutor markdown before TTS.
- Sentence chunking starts TTS during streaming.
- Clips save to `session/audio/<module-id>/<timestamp-seq>.<ext>`.

### Language and playback

The browser remembers the selected language. The optional `language` field on chat and speech requests and the STT query parameter accept Hinglish, Hindi and English. Default omits the preference. Explicit choices override configured speech language and transcription mode for that request. Hinglish uses `hi-IN` with `codemix`. Hindi and English use `transcribe` with `hi-IN` and `en-IN` respectively.

The tutor receives a language preference alongside the question. History stores the original question. The selector leaves notes, code and prior messages in place. Changing language clears in-memory playback clips. Speaking an existing message synthesizes its original text without translating it.

## UX requirements (target app)

- **Layout:** module sidebar / notes panel + chat transcript + composer.
- **Loading:** visible thinking indicator until first token; disable concurrent
  sends safely.
- **Markdown:** render assistant replies nicely; keep raw formatting out of
  speech.
- **Voice:** speak toggle, language selector, in-browser audio playback,
  saved-clip replay, mic-to-text.
- **Notes:** module README visible as notes; audio/explain controls later.
- **Errors:** show voice errors as a small note without breaking the text chat.
- **Visual style:** warm Paper surfaces, Inter, teal controls and the Lyceum mascot.

## Phases

1. **Doc + extraction** — **done**: server helpers/API extracted from the
   inline page, notes/history routes added, route guards and chat stream tested.
2. **Minimal React app** — **done**: `packages/web-app` with module picker,
   notes panel, repository-stored history restore, streaming chat, safe
   markdown (including tables), thinking state, queued/replayable audio, and
   mic STT. Started via `lyceum web`.
3. **Voice polish**: language selector shipped. Remaining work includes notes explain/listen,
   latency improvements, clip history/indexing.
4. **Course builder in web**: clarify/research/plan/author/resume UI on top of
   `BuildRunner`/`buildCourse` checkpoints.
5. **Hardening & packaging**: pairing/token option, release; asset bundling,
   CSP, and tests are in place.

## Open questions

- Should saved audio clips be per-message grouped/indexed (so history can
  replay them after reload) rather than only filename-ordered?
- How should the language selector interact with the tutor prompt vs README
  notes (speak the README directly vs generate a localized summary)?
- Do we need per-launch pairing tokens for v1 or is loopback + Host/Origin
  enough for local-only use?
