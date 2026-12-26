# lyceum — Socratic self-learning tutor

**Alpha.** APIs, storage layouts, and behavior can change without notice between
0.3.x releases.

A provider-agnostic coach that drives interactive courses through **Socratic
tutoring**: it never reveals solutions or pastes finished code, it asks what you
tried / predicted / observed before answering, and it uses the course's own
`bun test` suite as the only grader.

Built as a small monorepo of packages on top of the `@earendil-works/pi-agent-core`
agent loop.

## Features

- **Per-module TUI coach** — open a course, pick a module, chat with the tutor.
  Live streaming responses in native terminal scrollback, plus optional voice
  input (Ctrl+R / `/mic` → Sarvam Saaras STT) and spoken replies (`--voice` →
  Sarvam Bulbul TTS).
- **Local web GUI** — `lyceum web` serves a loopback-only browser client with
  module notes, chat history, streaming replies, replayable spoken audio, and
  microphone input. Provider keys stay server-side.
- **Spoiler-proof** — `solutions/` and `project/solution.js` are mechanically
  gated: the model's `read_file` and `grep` tools refuse them at the code level,
  not just in the prompt.
- **`run_tests` is the only grader** — the coach runs the module's own test
  suite and relays the output verbatim.
- **Module context** — each session injects the module README and your exercise
  stub into the prompt, so the coach actually reads the question.
- **Session history** — every conversation is stored under the course at
  `session/<module-id>.json`; reopening a module resumes the transcript and
  seeds the coach with your earlier turns.
- **Per-user coaching config** — XDG config dir with provider defaults, custom
  coaching instructions, and on-demand skills (see Configuration).
- **Provider-agnostic** — OpenAI-compatible endpoints, OpenRouter, Ollama; env
  vars or config file.
- **Course generation** — `/new <course name>` inside the TUI runs a full
  pipeline: clarifying questions, web research, a prerequisite-ordered
  curriculum plan, then per-module authoring with an AI agent — checkpointed,
  resumable (`lyceum resume` / `/resume` continues from the next pending
  module), and verified (a module only counts as drafted once its README,
  exercise stub, and test grader actually land under `modules/<dir>/`).

## Quick start

```sh
npm install -g @androff/tutor-ai
mkdir my-course && cd my-course
lyceum
```

Bare `lyceum` opens the TUI home command surface. From there `/new <course name>`
builds a course; `lyceum resume` (or `/resume`) continues a checkpointed build
from its next pending module. Once modules exist, `lyceum <module>` opens a
session (or `lyceum --voice` opens the module picker with spoken replies). Inside a
session: ask about the exercise, let the coach run the tests, `/tree` rewinds,
`Ctrl+R` (or `/mic`) toggles microphone input, `Esc` stops a run, `Ctrl+C`
quits.

## Course layout

A course is any directory with `modules/`, one subdirectory per module:

```
course/
├── package.json          # `bun test` is the referee for the whole course
├── modules/
│   └── 01-routing/
│       ├── README.md     # module notes (injected into the coach's context)
│       ├── exercise/     # student exercise files (index.js)
│       ├── tests/        # the grader (index.test.js)
│       ├── project/      # optional capstone (solution.js is gated)
│       └── solutions/    # NEVER shown to the coach
├── session/              # per-module conversation history (gitignore this)
├── .lyceum/              # course-generation state (gitignore this)
│   ├── research.json     # web research findings (research stage)
│   ├── outline.json      # course name + topic (plan stage)
│   └── plan.json         # checkpoint: prompt, full outline, per-module status
└── PROGRESS.md           # Learn-in-Public progress notes (optional)
```

Generate a course from inside the TUI with `/new <course name>` — the pipeline
clarifies, researches, plans, and authors the next module, checkpoints progress
in `.lyceum/plan.json`, and `lyceum resume` / `/resume` continues from there.
The hidden `lyceum new <course-name>` CLI command remains available for scripts.

## TUI-first CLI

Interactive work lives in the TUI and its slash commands; the CLI is just the
launcher plus one-shot config/voice utilities.

| Command | Description |
| --- | --- |
| `lyceum` | Open the TUI home surface (`/new`, `/resume`, `/list`, `/provider`, `/model`, `/help`) |
| `lyceum resume` | Resume the course checkpoint from its next pending module in the TUI |
| `lyceum web [--port <n>]` | Open the local web GUI at `http://localhost:4321` (loopback only) |
| `lyceum <module>` | Open the TUI straight into a module session |
| `lyceum --voice` | Open the module picker and speak replies (Sarvam Bulbul TTS) |
| `lyceum setup` | Write the user config to the XDG config dir (interactive) |
| `lyceum speak <text>` | Standalone Sarvam TTS playback (needs `SARVAM_API_KEY`) |
| `lyceum transcribe <file>` | Transcribe an audio file with Sarvam Saaras STT |
| `lyceum listen [--seconds <n>]` | Record a short microphone clip and transcribe it (Saaras STT) |

TUI slash commands:

| Command | Description |
| --- | --- |
| `/new <course name>` | Build a course: clarify → research → plan → author the next module |
| `/resume` | Continue the checkpointed course build from its next pending module |
| `/list` | Show course module ids |
| `/provider` | Search providers and connect with a masked key prompt |
| `/model` | Search and switch models for the current provider |
| `/help` | List home commands |
| `/tree` | Rewind a session to any earlier turn |
| `/mic` | Start / stop microphone input (same as `Ctrl+R`) |

Old CLI commands `new`, `run`, `list`, and `provider` still work for scripts
but are hidden from `lyceum --help`. See
[packages/cli/README.md](packages/cli/README.md) for the full CLI reference
(commands, environment variables, config layout, TUI keys).

## Configuration

On the home screen or in chat, type `/pro` and press Tab to open the provider
list. Type to filter, move with ↑/↓, and press Enter to select. Check the
endpoint before pasting a key into the hidden prompt. Use `/model` the same
way to change models. Esc cancels. Changes apply immediately. Environment
overrides take priority again on restart. A model change using an unsaved
environment key lasts only for this session.

Lyceum remembers each provider’s key and last available model in
`~/.config/lyceum/config.json` (or under `$XDG_CONFIG_HOME`). Keys are
stored in plaintext with owner-only permissions. Switching with `/provider`
reuses a key only for the same provider and endpoint. To replace a key,
run `lyceum setup --provider <name>`.

Browse the [models.dev](https://models.dev) catalog and choose a provider.

```sh
lyceum models                    # list compatible provider IDs
lyceum models deepseek           # available model IDs, default first
lyceum setup --provider deepseek # check the displayed endpoint and enter the key
lyceum models --refresh          # force a catalog update
```

Use `--model <id>` with `setup --provider` to override the default.
OpenAI, OpenRouter and local Ollama retain their defaults. Other providers
use the alphabetically first eligible model. The catalog includes HTTPS
OpenAI-compatible endpoints with tool-capable text models. Sarvam offers chat
models (such as `sarvam-105b`) alongside its voice APIs. For other endpoints
use interactive `lyceum setup`.

The CLI checks for updates on catalog use after 24 hours. Offline, it uses
the previous cache or the bundled snapshot. Setup saves the endpoint and
model alongside the key, so catalog updates never reroute existing sessions.
Run setup again to change the saved selection. In a source checkout use
`bun run lyceum` in place of `lyceum`.

For automatic detection, run `bun run lyceum setup --key-only` and paste an OpenAI or OpenRouter key.
OpenRouter keys (`sk-or-`) use `openrouter/free`. Other keys default to OpenAI
with `gpt-4o-mini`. This replaces saved chat settings and keeps voice settings.
Use `/provider` to check the selection. For a custom endpoint use `lyceum setup`.

Environment variables take priority. A different environment key skips the
saved key’s endpoint and model. Explicit URL and model overrides still apply.

| Env var | Meaning |
| --- | --- |
| `OPENAI_API_KEY` | OpenAI or compatible API key |
| `OPENROUTER_API_KEY` | OpenRouter key when OPENAI_API_KEY is unset |
| `OPENAI_BASE_URL` | Base URL for an OpenAI-compatible endpoint |
| `TUTOR_MODEL` | Model id |
| `OLLAMA_HOST` | Ollama endpoint (implies the Ollama provider) |
| `SARVAM_API_KEY` | Sarvam API key for Bulbul TTS and Saaras STT |
| `SARVAM_TTS_MODEL` | Optional TTS model override (default `bulbul:v3`) |
| `SARVAM_TTS_SPEAKER` | Optional Bulbul speaker name |
| `SARVAM_TTS_LANGUAGE` | Optional BCP-47 language code (default `en-IN`) |
| `SARVAM_STT_MODEL` | Optional STT model override (default `saaras:v4`) |
| `SARVAM_STT_MODE` | Optional mode: `transcribe` (default), `translate`, `verbatim`, `translit`, `codemix` |
| `SARVAM_STT_LANGUAGE` | Optional BCP-47 language code (omitted → auto-detect) |
| `XDG_CONFIG_HOME` | Config base dir (default `~/.config`) |

Per-user config lives in `~/.config/lyceum/` (or `$XDG_CONFIG_HOME/lyceum`):

```
lyceum/
├── config.json        # { "provider": { apiKey, baseUrl, model }, "voice": { apiKey, model, speaker, languageCode, sttModel, sttLanguageCode, sttMode } }
├── system-prompt.md   # coaching instructions (8 KB cap)
└── skills/            # *.md skills, loaded on demand (list_skills / get_skill)
```

## Session history

Each module keeps its conversation in `<course>/session/<module-id>.json`
(JSON array of `{ who, text, ts }` turns, capped at 500). On resume the last 50
turns are seeded into the model, so follow-up questions carry context. Writes
are best-effort: a read-only course directory never breaks the chat.

Web GUI voice clips are saved under `<course>/session/audio/<module-id>/` so
they can be replayed. Add `session/` to your course's `.gitignore` so the
conversations and audio stay local.

## Monorepo layout

```
packages/
├── agents/   # Socratic agent loop: session, policy (system prompt), authoring
├── cli/      # `lyceum` — commander CLI + pi-tui TUI (published as @androff/tutor-ai)
├── core/     # spoiler-gated tools: run_tests, read_file, grep
├── llms/     # provider gateway (openai / openrouter / ollama)
├── voice/    # Sarvam Bulbul TTS + Saaras STT + microphone capture
├── shared/   # course-layout resolver, module types, spoiler checks
├── web/      # React + Vite landing page (`bun run dev` in packages/web)
└── web-app/  # local web GUI (built by `bun run build`, served by `lyceum web`)
```

## Development

Requires Bun >= 1.3.14.

```sh
bun install
bun test            # planner, course-builder, author, spoiler gates, provider, history, TTS/STT, TUI, web
bun run typecheck   # tsc --noEmit (typescript 6.0.3, strict)
bun run lint        # eslint packages
bun run smoke       # live agent-loop smoke against a mock SSE server
bun run build       # build packages/web-app, bundle CLI, and copy web assets to dist/web
```

`AGENTS.md` at the repo root is the tutor's own Socratic policy — the load-bearing
spec for how the coach behaves.

### Releases

`packages/cli` is published to npm as `@androff/tutor-ai`. Version bumps land on
`main`; the `cli-v<semver>` tag triggers the publish workflow (see
`.github/workflows/publish.yml`). CI runs the full check suite on every push.
