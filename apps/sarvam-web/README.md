# Lyceum hosted demo

[Open the demo](https://sarvam-web.vercel.app/learn) to try the Express.js starter lesson. This Next.js app is independent of the CLI and its local web UI.

## Try the lesson

1. Open **Exercise** on mobile or use the center editor on desktop. Drag the dividers, use the arrow keys, or double-click a divider to reset it.
2. Select **Run tests** or press Ctrl/⌘ + Enter. Predict an outcome before each run. The prediction stays in your browser. The five starter tests intentionally fail until you implement the exercise.
3. Compare the output with your prediction. The browser uses a Web Worker with a small subset of Bun test assertions and a five-second timeout. Only run code you trust.
4. **Share code** attaches a snapshot of up to 8,000 characters. Preview it and remove secrets before sending a question. Edit after attaching? Remove the attachment and attach a new snapshot. **Share test output** inserts text into the draft.
5. Pick a lesson language in the Tutor header and press the language icon in **Notes** to read the lesson through **Sarvam Mayura**. Code blocks, inline code, URLs and line breaks stay intact; press it again to return to the original English notes.
6. Open the usage indicator to see remaining requests or choose **Reset demo**. After confirmation this clears exercises, drafts and conversation history in this browser. It preserves preferences, panel sizes and quotas.

The browser saves code and up to 60 conversation turns locally. The tutor receives lesson context, your question, up to six recent turns and any snapshot you explicitly attach. The app sends the snapshot once and omits it from stored conversation history. Text you paste into messages or text quoted by the tutor can still appear in history. Sarvam handles chat, microphone transcription, speech synthesis and lesson-note translation. Resetting local storage cannot recall data already sent.

| Sarvam product | Used for |
| --- | --- |
| `sarvam-105b` | Streaming Socratic tutor replies |
| `saaras:v4` | Code-mixed voice input with lesson `keyterms` |
| `bulbul:v4-flash` | Spoken hints and reply playback |
| `mayura:v1` | Translating lesson notes into the selected language, including Hinglish/Tanglish Roman code-mixed output |

## Develop

From the repository root with Bun and Node.js 22 installed, run

```sh
bun install --frozen-lockfile
bun run --cwd apps/sarvam-web dev
```

Open [localhost:3000/learn](http://localhost:3000/learn). The editor and tests work without credentials. For AI features use server-only environment variables in an untracked `apps/sarvam-web/.env.local` file or your hosting provider's secrets manager.

| Variable | Purpose |
| --- | --- |
| `SARVAM_API_KEY` | Server key for Sarvam 105B, Saaras, Bulbul v4 Flash and Mayura |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis REST endpoint and write token. The `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` pair also works. |
| `LYCEUM_LIMIT_CHAT`, `LYCEUM_LIMIT_STT`, `LYCEUM_LIMIT_SPEAK`, `LYCEUM_LIMIT_TRANSLATE` | Daily per-IP limits, defaulting to 12, 8, 12 and 4 |
| `LYCEUM_GLOBAL_LIMIT_CHAT`, `LYCEUM_GLOBAL_LIMIT_STT`, `LYCEUM_GLOBAL_LIMIT_SPEAK`, `LYCEUM_GLOBAL_LIMIT_TRANSLATE` | Daily shared limits, defaulting to 150, 100, 150 and 40 |
| `LYCEUM_TTS_MAX_CHARS` | Lower the 500-character speech ceiling |
| `LYCEUM_PAUSE_AI` | Set to 1 and redeploy to pause paid operations |

Limits reset at midnight UTC. The server reserves usage before provider calls. Failed operations restore personal quota while the shared daily cap still counts attempts to protect provider credits. If only speech fails, the successful text reply counts. Spoken chat reserves both chat and speech. A new translation reserves one credit and runs up to two Mayura calls at a time. Redis shares the bundled notes by lesson content, model and language for seven days. Hits spend no translation credits. A simultaneous request receives a retry message while the first translation runs. If Mayura damages a placeholder, the affected section stays in English and the partial result expires after 15 minutes. No learner input is cached. These are request caps, not currency limits. The app uses Vercel's forwarded IP header. Without this header visitors share one fallback bucket. A missing or unreachable Redis store pauses paid requests.

## Build and deploy

```sh
bun run test
bun run build:demo
```

Vercel receives only this directory. The preparation script copies an allowlist of shared voice, language, Markdown and keyterm files and packages the starter module from `demo-course/` into ignored `src/generated/`. Run `bun run prepare:demo` after changing the source packages during development. Never edit the generated files.

For a linked Vercel project run `bun run --cwd apps/sarvam-web deploy` from the repository root. This prepares the files, stages tracked source files and allowlisted build assets under the project's `apps/sarvam-web` Root Directory and publishes to production. The GitHub hosted-demo job checks the build without production secrets. CLI release tags publish to npm independently.
