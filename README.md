<p align="center">
  <img src="assets/lyceum.svg" width="108" alt="Lyceum tutor">
</p>

# lyceum

**Learn to code out loud.** Lyceum is an open-source Socratic coding tutor for your terminal and browser. Pick a topic, build a course in a local folder, and talk through each exercise while you work in your own editor.

[Try the hosted demo](https://sarvam-web.vercel.app/) · [Quickstart](#quickstart) · [Voice](#voice-and-hinglish) · [Providers](#choosing-a-model) · [CLI reference](packages/cli/README.md) · [Development](#development)

## Demo

[**Start the interactive Express.js lesson**](https://sarvam-web.vercel.app/learn) in your browser without installing anything or signing up. Ask for a hint in Hinglish, edit the starter code, and run the tests. The demo includes one lesson with daily limits on chat and voice. The hosted app uses Sarvam 105B for tutoring, Saaras v4 for voice input, Bulbul v4 Flash for spoken hints and Mayura for translating lesson notes into your chosen language. [Run Lyceum locally](#quickstart) to create your own courses.

[![Learn to code with a personal AI mentor. Watch a learner debug an Express route with Lyceum.](assets/lyceum-demo.gif)](./lyceum-launch.mp4)

[Watch the 52-second showreel with sound](./lyceum-launch.mp4) · [View the poster](assets/lyceum-launch-poster.jpg)

## What a lesson feels like

Imagine you're setting up an Express app. The server starts, but a test expected one POST route registration and found zero.

> **You** — I created the app and started the server. Why is the test failing?
>
> **Lyceum** — What do you think `express()` returns? What did you do with that object before starting the server?

That's an example exchange. You make a prediction, edit the exercise, and ask Lyceum to run the module's tests. The tutor uses the actual test output to guide the next question. Once the tests pass, it asks you to explain the fix in your own words.

The [tutoring policy](AGENTS.md) calls for one hint at a time and leaves edits to you. The file tools block access to solution paths. The course's tests determine whether your work passes.

## Quickstart

Install [Bun](https://bun.sh/) 1.3.14 or newer. You'll need a chat provider with a model that supports tool calls and a `SARVAM_API_KEY` for voice (text-only mode also works without it).

### 1. Start in an empty directory

```sh
bun install -g @androff/tutor-ai
mkdir express-course && cd express-course
lyceum
```

You can also install with `npm install -g @androff/tutor-ai`. The CLI still runs on Bun.

### 2. Connect a model and create the course

At the Lyceum home screen, type `/provider`. Search for a provider, check the endpoint, then enter your key in the masked prompt. Use `/model` to choose a model. If you've already configured a provider, you can skip straight to the course prompt.

```text
/new Express app setup and routing
```

Answer the tutor's questions about your goals and experience. Lyceum researches the topic, plans the course and writes the first module with notes, exercise files and tests. The exact module names depend on your answers.

**Use `/resume` to build the next module.** Each run drafts one module from the saved plan. From your shell, the equivalent is `lyceum resume`. Starting a different `/new` prompt in a directory that already contains `modules/` appends a module.

### 3. Open a lesson

| Where you want to work | How to start |
| --- | --- |
| Browser | In another terminal in the course directory, run `lyceum web` and visit [localhost:4321](http://localhost:4321). Choose a module to see notes and chat side by side. |
| Terminal | Type `/list` on the home screen. Quit with Ctrl+C, then run `lyceum <module>` in your shell, replacing `<module>` with a listed ID. |
| Editor | Open the course folder alongside either interface. Find the module's exercise, read the bug comment, and tell the tutor what you expect before running tests. |

If port 4321 is busy, use `lyceum web --port 4322`. The web server listens on loopback only.

### Arrange the workspace

Drag the divider between **Notes** and **Tutor**. Focus the divider and use the arrow keys to resize, or double-click it to reset. The browser remembers the split. In a narrow window, switch between Notes and Tutor using the header tabs.

Use the magnifier to find text in the lesson. Select a passage and choose **Quote selection in chat** to ask about it. Quick actions like **Run tests** put a request in your draft. Add your prediction and press Enter to send, or Shift+Enter for a new line.

## Voice and Hinglish (Powered by Sarvam AI)

Lyceum is built voice-first for Indian developers. Sarvam **Saaras v4** transcribes code-mixed speech (biased with programming `keyterms` extracted automatically from the active lesson's README), and **Bulbul v3** speaks Socratic nudges aloud sentence-by-sentence — cleaning Markdown and chunking on Devanagari danda (`।`).

```mermaid
flowchart LR
  Mic["Learner Voice\n(Hinglish / Tanglish / Indic)"] --> STT["Sarvam Saaras v4\ncodemix + module keyterms"]
  STT --> Badge["Detected language &\nconfidence badge"]
  STT --> Agent["Socratic Tutor Agent\n+ run_tests grader"]
  Agent --> TTS["Sarvam Bulbul v3\nMarkdown-cleaned TTS"]
  TTS --> Audio["Replayable audio\nsession/audio/"]
```

Set `SARVAM_API_KEY` in the environment of the process running Lyceum. Restart the web server if it was already running. For mixed Hindi and English input, try the code-mixed transcription mode.

```sh
export SARVAM_STT_MODE=codemix
lyceum web
```

- **Browser** — Choose **Hinglish**, **Hindi**, **English**, **Tanglish**, **Tamil**, **Telugu**, **Bengali**, **Marathi**, or **Kannada** beside **Speak replies**. This sets the language for dictation, tutor replies, and spoken playback. Choose **Default** to use your saved or environment voice settings. Click **Ask by voice**, allow microphone access, then click **Stop** or wait for the 29-second limit. Lyceum sends the module's inline code terms as Saaras `keyterms` and displays the detected language and confidence below the composer. Enable **Speak replies** to hear the tutor and replay any saved clip later.
- **Terminal** — Run `lyceum --voice` and pick a module. Press Ctrl+R or use `/mic` to start and stop recording. The terminal sends the transcript when recording stops.
- **Check voice separately** — Try `lyceum listen --seconds 5`, `lyceum transcribe question.wav`, or `lyceum speak "What did you try?"`. Terminal capture and playback use local audio utilities.

For example, ask *“Maine server start kiya, phir bhi POST route ka test kyun fail ho raha hai?”* The transcription mode controls how speech becomes text. Set `SARVAM_TTS_LANGUAGE` separately for spoken output. See the [voice and environment options](packages/cli/README.md).

## Choosing a model

The provider picker uses a [models.dev](https://models.dev/) catalog of compatible providers and tool-capable text models. Type to filter, use the arrow keys to move and Enter to select. Esc cancels. You can switch providers and models from home or during chat.

```sh
lyceum models
lyceum models deepseek
lyceum setup --provider deepseek
lyceum models --refresh
```

Use `lyceum setup` for a custom OpenAI-compatible endpoint. For a local model, configure `OLLAMA_HOST` and `TUTOR_MODEL`. A bundled catalog and a local cache keep provider discovery available offline. Course research and hosted services still need network access.

| Setting | Purpose |
| --- | --- |
| `OPENAI_API_KEY`, `OPENROUTER_API_KEY` | Supply chat credentials. The OpenAI key takes precedence when both are set. |
| `OPENAI_BASE_URL`, `TUTOR_MODEL` | Override the endpoint and model ID. |
| `SARVAM_API_KEY` | Enable speech recognition and synthesis. |
| `SARVAM_STT_MODEL`, `SARVAM_STT_LANGUAGE`, `SARVAM_STT_MODE` | Configure transcription. Defaults are Saaras v4, automatic language detection and transcription. |
| `SARVAM_TTS_MODEL`, `SARVAM_TTS_LANGUAGE`, `SARVAM_TTS_SPEAKER` | Configure speech. The default model is Bulbul v3 with `en-IN`. |

Environment overrides take priority on restart. If the wrong provider is selected, check your exported keys, endpoint and model before reconnecting.

## Commands to keep handy

| In Lyceum | Action |
| --- | --- |
| `/help` | See available home commands. |
| `/new <topic>` · `/resume` | Start a course or continue its saved plan. |
| `/list` | Find module IDs. |
| `/provider` · `/model` | Connect a provider or change models. |
| `/tree` | Rewind a module conversation. Selecting a turn removes later turns from saved history. |
| `/mic` · Ctrl+R | Start or stop voice input during a session. |
| Esc · Ctrl+C | Stop the current action or quit Lyceum. |

Run `lyceum --help` for shell commands. The [CLI guide](packages/cli/README.md) covers setup, custom instructions, skills and scripting.

## Files and privacy

A typical course folder looks like this. The module ID is illustrative.

```text
express-course/
├── modules/
│   └── 01-app-setup/
│       ├── README.md          lesson notes
│       ├── exercise/          files you edit
│       └── tests/             module grader
├── .lyceum/
│   └── plan.json              course outline and build checkpoint
└── session/
    ├── 01-app-setup.json     conversation history
    └── audio/                 replayable web voice clips
```

- **Before sharing a course**, exclude `session/` and `.lyceum/` from version control. Review course files and tests before running code from an unfamiliar source.
- **Provider keys** live in `~/.config/lyceum/config.json` or `$XDG_CONFIG_HOME/lyceum/config.json`. They are stored in plaintext with owner-only permissions. The picker reuses a saved key for the same provider and endpoint. Use `lyceum setup --provider <name>` to replace it.
- **Network requests** depend on your configuration. The chosen model receives conversation and course context. Course research uses web search. Voice input sends audio to Sarvam, and voice playback sends reply text for synthesis. The browser talks to the local server, which holds the API keys.

## Development

Clone the repository and run these commands from the root.

```sh
bun install
bun run lyceum --help
bun run --cwd packages/web dev
```

The [hosted demo](apps/sarvam-web/README.md) has its own Next.js landing page, browser editor and setup guide. The standalone project site lives in [packages/web](packages/web). The local tutor UI lives in [packages/web-app](packages/web-app). To test the bundled experience, run `bun run build` at the repository root, then invoke `bun /absolute/path/to/tutor/packages/cli/dist/bin.js web` from a course directory.

| Package | Responsibility |
| --- | --- |
| [cli](packages/cli) | Terminal UI, provider setup and local web server |
| [agents](packages/agents) | Tutoring sessions, course planning and authoring |
| [core](packages/core) · [shared](packages/shared) | Tool permissions, test execution and course discovery |
| [llms](packages/llms) · [voice](packages/voice) | Chat providers and Sarvam audio |
| [sdk](packages/sdk) | Shared exports for programmatic use |

```sh
bun run typecheck
bun run lint
bun run test
bun run smoke
bun run build
bun run build:demo
bun run --cwd packages/web build
```

Lyceum is in alpha. Storage layouts and APIs can change. The [publish workflow](.github/workflows/publish.yml) releases `@androff/tutor-ai` from tags matching `cli-v<semver>`.

## License and credits

Lyceum is [MIT licensed](LICENSE). The [tutor mascot](assets/README.md) adapts Pablo Stanley's [Open Peeps](https://www.openpeeps.com/) under CC0. The landing page uses [Inter](packages/web/fonts/Inter-LICENSE.txt) and [Lucide](https://lucide.dev/).
