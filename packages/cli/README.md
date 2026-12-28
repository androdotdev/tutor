# `@androff/tutor-ai` — the `lyceum` CLI

**Alpha.** Commands, flags, and config formats can change between 0.3.x releases.

Socratic tutor & author for self-learning courses. A provider-agnostic coach
that never reveals solutions, never pastes finished code, and uses the course's
own `bun test` suite as the only grader.

Demo: https://github.com/androdotdev/tutor/blob/main/lyceum-launch.mp4

## Install

```sh
npm install -g @androff/tutor-ai
```

Requires Bun >= 1.3.14 at runtime (the bundled binary is a Bun script).

## TUI-first commands

`lyceum` is a TUI-first tool. Interactive work lives in the TUI and its slash
commands; the CLI only launches the TUI, writes config, and runs one-shot voice
utilities.

### `lyceum [module]`

Open the Socratic TUI:

- bare `lyceum` opens the **home command surface** (works in an empty folder so
  `/new` can build a course there)
- `lyceum <module>` jumps straight into that module's session (module id,
  directory, or title)
- add `--voice` to speak each tutor reply aloud with Sarvam Bulbul TTS
  (requires `SARVAM_API_KEY`); `lyceum --voice` opens the module picker

### `lyceum resume`

Resume a checkpointed course build from `.lyceum/plan.json` in the TUI — it
opens the home surface with the next pending/failed module already authoring.
Use `/resume` on the home screen for the same thing. Fails with a clear hint
when there is no plan or every module is already drafted.

### `lyceum web [--port <n>]`

Open the local web GUI in your browser (default `http://localhost:4321`). The
server binds `127.0.0.1` only and rejects foreign `Host`/`Origin` requests, so
it is never exposed to the network. It reuses the same module sessions,
README notes, saved history, and Sarvam STT/TTS as the TUI; provider keys stay
server-side. Spoken replies are saved under `session/audio/<module-id>/` and
can be replayed from each reply.

The built UI ships with the published CLI. In a repo checkout, run
`bun run build` once before launching `lyceum web` from source.

TUI commands:

| Command | Action |
| --- | --- |
| `/new <course name>` | Build a course: clarify → research → plan → author the next module (interactive, resumable) |
| `/resume` | Continue the checkpointed course build from its next pending module |
| `/list` | Show course module ids |
| `/provider` | Search providers and connect with a masked key prompt |
| `/model` | Search and switch models for the current provider |
| `/help` | List home commands |
| `/tree` | Rewind a session to any earlier turn |
| `/mic` | Start / stop microphone input (Sarvam Saaras STT) |

TUI keys:

| Key | Action |
| --- | --- |
| Up / Down, Enter | Pick a module (module picker) |
| Enter | Send the input line (or stop recording while the mic is live) |
| Ctrl+R | Start / stop microphone input (Sarvam Saaras STT) |
| Esc | Stop the in-flight run, cancel recording, or go back |
| Ctrl+C | Quit |

While the coach is working, the streaming answer renders incrementally and the
transcript lives in native terminal scrollback (use your terminal/tmux scroll
for history). Microphone captures are capped at 30 seconds (the REST API
limit); a completed transcript is sent as your next message automatically.

### `lyceum models` and named setup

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

### `lyceum setup`

Interactively write the user config to the XDG config dir
(`$XDG_CONFIG_HOME/lyceum/config.json`, default `~/.config/lyceum/config.json`):
API key, base URL, model, and an optional Sarvam API key for Bulbul TTS +
Saaras STT.
Current values are shown as defaults, so re-running updates in place;
`system-prompt.md` is a separate file and is untouched.
Use `/provider` in the TUI (or the hidden `lyceum provider` command) afterwards
to see the resolved result — remember env vars (`OPENAI_API_KEY`,
`OPENAI_BASE_URL`, `TUTOR_MODEL`, `OLLAMA_HOST`) still win over the config file.

### `lyceum speak <text>`

Speak text aloud via Sarvam Bulbul TTS (standalone check for `--voice`).
Requires `SARVAM_API_KEY`. Options: `--lang <code>` (BCP-47, default
`SARVAM_TTS_LANGUAGE` or `en-IN`), `--speaker <name>`, `--model <name>`.
Long text is chunked to the API limit and played with the OS audio player
(ffplay/mpv/paplay/pw-play/aplay on Linux, afplay on macOS).

### `lyceum transcribe <file>`

Transcribe an audio file with Sarvam Saaras STT (requires `SARVAM_API_KEY`).
Accepts wav/mp3/ogg/flac/m4a/webm/etc., up to 30 seconds per REST request.
Options: `--lang <code>` (BCP-47; omitted → auto-detect),
`--model <name>` (default `SARVAM_STT_MODEL` or `saaras:v4`),
`--mode <mode>` (`transcribe`, `translate`, `verbatim`, `translit`, `codemix`).
Prints the transcript.

### `lyceum listen [--seconds <n>]`

Record a short clip from the microphone and transcribe it with Saaras STT.
`--seconds` defaults to 8 and is clamped to 1–30. Uses whichever OS recorder is
available (`arecord`/`parec`/`pw-record`/`ffmpeg` on Linux, `ffmpeg`/`rec` on
macOS, `ffmpeg` on Windows). Also accepts `--lang`, `--model`, and `--mode`.

## Environment variables

| Env var | Meaning |
| --- | --- |
| `OPENAI_API_KEY` | API key |
| `OPENAI_BASE_URL` | Base URL for an OpenAI-compatible endpoint |
| `TUTOR_MODEL` | Model id (default `gpt-4o-mini`, or `openrouter/free` on OpenRouter) |
| `OLLAMA_HOST` | Ollama endpoint — implies the Ollama provider |
| `SARVAM_API_KEY` | Sarvam API key for Bulbul TTS and Saaras STT |
| `SARVAM_TTS_MODEL` | Optional TTS model override (default `bulbul:v3`) |
| `SARVAM_TTS_SPEAKER` | Optional Bulbul speaker name |
| `SARVAM_TTS_LANGUAGE` | Optional BCP-47 language code (default `en-IN`) |
| `SARVAM_STT_MODEL` | Optional STT model override (default `saaras:v4`) |
| `SARVAM_STT_MODE` | Optional mode: `transcribe` (default), `translate`, `verbatim`, `translit`, `codemix` |
| `SARVAM_STT_LANGUAGE` | Optional BCP-47 language code (omitted → auto-detect) |
| `XDG_CONFIG_HOME` | Config base dir (default `~/.config`) |

Environment variables always win over the config file, key by key.

## Per-user config (`~/.config/lyceum/`)

```
lyceum/
├── config.json        # { "provider": { apiKey, baseUrl, model }, "voice": { apiKey, model, speaker, languageCode, sttModel, sttLanguageCode, sttMode } }
├── system-prompt.md   # coaching instructions appended to the policy (8 KB cap)
└── skills/            # *.md skills, loaded on demand via list_skills / get_skill
```

`config.json` example:

```json
{
  "provider": { "apiKey": "sk-...", "baseUrl": "http://127.0.0.1:11434/v1", "model": "llama3.2" },
  "voice": {
    "apiKey": "sk_sarvam_...",
    "languageCode": "en-IN",
    "sttModel": "saaras:v4",
    "sttMode": "transcribe"
  }
}
```

## Hidden compatibility commands

These older CLI commands still work for scripts and headless runs, but are
hidden from `lyceum --help` because the TUI slash commands are canonical.

### `lyceum new <course-name> [--dir <path>]`

Generate a course from a course name. Every positional word is part of the
name, so quoting is never required: `lyceum new make a docker course` works.
Four stages run in sequence:

1. **Clarify** — asks up to 3 questions (level, scope, format) before planning;
   `--yes` skips them.
2. **Research** — the agent searches the web (`web_search`, no API key) and
   writes a sourced findings report to `.lyceum/research.json`. This stage is
   required; `--no-research` opts out for cheap or offline runs.
3. **Plan** — the planner writes the course metadata to `.lyceum/outline.json`
   (`{ name, topic }`) and delivers one module file per module, ordered by
   prerequisite dependencies (the id IS the teaching sequence, difficulty
   ramping intro → core → capstone). The assembled outline is saved to
   `.lyceum/plan.json` as the checkpoint; the per-module delivery files are
   cleaned up afterwards. A model that plans in prose instead of writing files
   is rescued by parsing the outline out of its final text.
4. **Build** — the next pending module is authored in outline order (skeleton
   created first: `exercise/`, `tests/`, `solutions/`), continuing past a
   failing module; run `lyceum resume` or `/resume` for the next one. Each
   module's status is recorded in the checkpoint. A module is
   `drafted` only when `tests/index.test.js`, `exercise/index.js`, and
   `README.md` all land under `modules/<dir>/`; anything else is `failed` with
   the missing files named. A model that ends a turn without writing files
   (including turns cut off by the output token limit) is nudged back to
   `write_file` up to 3 times before the module is failed.

Every stage streams its reasoning and tool calls live and prints a
`waiting for model…` line before each model call, so a run never looks hung;
a failed research or plan stage reports exactly what the model got wrong.

```
lyceum new Express routing for beginners --dir ./express-course --modules 4
```

Options:

| Option | Meaning |
| --- | --- |
| `--dir <path>` | Course directory (default: current directory) |
| `--modules <n>` | Override the planned module count (2–8) |
| `--yes` | Skip clarifying questions |
| `--no-research` | Skip the web research stage |
| `--log` | Capture the full model stream to `.lyceum/new.log` (dev/testing) |

`--log` appends the raw stream of every stage (clarify, research, plan, and
each author session) to `.lyceum/new.log`: reasoning and answer text verbatim,
every tool call with its arguments and outcome, and each run's finish reason —
a fresh file per run, for debugging model behavior. It works in fresh, resume,
and append-mode runs.

**Resume** — `lyceum resume` (or `/resume` in the TUI) continues from the next
module still pending/failed; re-running the same `lyceum new` command does the
same, and a fully drafted plan is a no-op. A different prompt in a directory
that already has `modules/` appends one module with that title (today's
`add`/`draft` behavior, folded into `new`).

A non-zero exit reports how many modules failed. In append mode the joined
prompt is the new module's title (`lyceum new Query params`).

### `lyceum run [module]`

Hidden compatibility alias for the old TUI entry point: opens the module picker
without a module, or the module session directly. Accepts `--voice`.

### `lyceum list`

List the course's modules (id, title, topic). The course root is the nearest
ancestor containing `lyceum.yaml` or `modules/`.

### `lyceum provider`

Print the resolved LLM provider (provider id, model, base URL) — useful for
debugging config precedence.

## `.lyceum/` course-generation state

`/new` (or hidden `lyceum new`) leaves three files under the course's `.lyceum/`
(gitignore it):

| File | Written by | Contents |
| --- | --- | --- |
| `research.json` | research stage | web findings `{ findings: [{ claim, source_url }], caveats }` |
| `outline.json` | plan stage | course `{ name, topic }` |
| `plan.json` | CLI after planning | checkpoint: `{ prompt, outline, modules: [{ id, title, status }] }` — updated by the build stage |

The plan stage also uses `.lyceum/modules/<id>.json` as a per-module delivery
transport while planning; those files are removed once the outline is
assembled. `session/` holds TUI conversation history, one file per module.

## Session history

Each module's conversation is persisted to `<course>/session/<module-id>.json`
(a JSON array of `{ who, text, ts }` turns, capped at 500). Reopening a module:

- the stored conversation renders in the transcript, and
- the last 50 turns are seeded into the model so follow-up questions keep
  context.

Writes are best-effort — a read-only course directory never breaks the chat.
Add `session/` to the course's `.gitignore` to keep conversations local.

## Building & publishing

```sh
bun run build       # tsup → dist/bin.js
```

Releases are **tag-driven**: bump `packages/cli/package.json`, commit
(`release(cli): bump to X.Y.Z — …`), then push a `cli-vX.Y.Z` tag. The
publish workflow (`.github/workflows/publish.yml`) builds, sets the version
from the tag, and runs `npm publish --access public` with the `NPM_TOKEN`
secret. `files` ships only `dist`; npm always includes this README on the
package page.

### Hosting the CLI web server

The default local web server keeps its course history in `session/`. In the optional server mode (`LYCEUM_HOSTED=1`), each visitor's files live under `~/.lyceum/hosted/<course hash>/<visitor id>/`. Use a writable home outside the course. Existing hosted histories in the old course directory stay on disk and are not automatically imported. Course tools exclude the session directory.

Use only trusted courses. Tests run on the server with the server process's permissions. The CLI's in-memory rate limits reset on restart. The [public Next.js demo](../../apps/sarvam-web/README.md) instead runs exercises in the browser and uses Redis quotas.
