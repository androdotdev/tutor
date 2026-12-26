#!/usr/bin/env bun
import { Command, CommanderError, Option } from "commander";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveCourse, findModule, type ModuleDesc } from "@tutor/shared";
import { resolveProvider, type ProviderSelection } from "@tutor/llms";
import {
  buildCourse,
  clarifiedContext,
  createAuthorSession,
  fileLogger,
  loadCoursePlan,
  newCoursePlan,
  planCourse,
  runClarify,
  runResearch,
  saveCoursePlan,
  type BuildCourseResult,
  type ResearchReport,
} from "@tutor/agents";
import { addModule, buildAuthorTools } from "@tutor/core";
import { MAX_STT_SECONDS, recordAudio, speak, transcribeAudio, transcribeFile } from "@tutor/voice";
import { findCourseRoot } from "./root";
import { loadUserConfig, resolveTranscribeOptions, resolveVoiceOptions } from "./config";
import { loadCatalog } from "./catalog";
import { runSetup } from "./setup";

// Read at runtime (not bundled): ../package.json is the package root both in
// the repo (packages/cli/) and in the installed npm package (dist/).
const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string;

const HELP_FOOTER = `TUI (bare \`lyceum\` opens the command surface):
  /new <course name>        build a course (clarify → research → plan → author)
  /resume                   continue from the next pending module
  /provider /model          connect a provider · switch models
  /list /help               modules · slash commands
  /tree /mic (Ctrl+R)       rewind a session · voice input (Saaras STT)
  Esc stop/cancel/back · Ctrl+C quits · --voice speaks replies (Bulbul TTS)

env:
  OPENAI_API_KEY / OPENAI_BASE_URL   (or OLLAMA_HOST)  — the coach's brain
  TUTOR_MODEL                       — model override
  SARVAM_API_KEY                    — Sarvam TTS (Bulbul) + STT (Saaras)
  SARVAM_TTS_MODEL / _SPEAKER / _LANGUAGE — optional Bulbul overrides
  SARVAM_STT_MODEL / _MODE / _LANGUAGE    — optional Saaras overrides (default saaras:v4, transcribe, auto-detect)
config (~/.config/lyceum/):
  config.json                       — provider {apiKey,baseUrl,model} + voice {apiKey,model,speaker,languageCode,sttModel,sttLanguageCode,sttMode}
  system-prompt.md                  — coaching instructions appended to the policy
  skills/*.md                       — skills loaded on demand (list_skills/get_skill)
env vars win over config.json, key by key.`;

/** A command failure with a specific process exit code. */
class CliError extends Error {
  constructor(message: string, readonly exitCode = 1) {
    super(message);
  }
}

async function loadCourse(): Promise<{ courseRoot: string; modules: ModuleDesc[] }> {
  // Course root = nearest ancestor with lyceum.yaml or modules/ (cwd starts the walk).
  const courseRoot = findCourseRoot(process.cwd());
  if (!courseRoot) {
    throw new CliError("no course root found (no lyceum.yaml or ./modules directory). cd into the course.");
  }
  const modules = await resolveCourse(courseRoot);
  return { courseRoot, modules };
}

async function launchTui(moduleArg?: string, opts?: { home?: boolean; voice?: boolean; resume?: boolean }): Promise<void> {
  // Home works in ANY folder — including a fresh course-building folder with
  // no modules/ yet (the /new pipeline creates it). The picker (`--voice`
  // without a module) and direct module sessions require a resolved course.
  const courseRoot = findCourseRoot(process.cwd()) ?? (opts?.home ? process.cwd() : null);
  if (!courseRoot) {
    throw new CliError("no course root found (no lyceum.yaml or ./modules directory). cd into the course.");
  }
  const modules = await resolveCourse(courseRoot);
  if (!modules.length && !opts?.home) throw new CliError(`no modules found in ${courseRoot}/modules`);
  let initial: ModuleDesc | undefined;
  const target = moduleArg?.trim();
  if (target) {
    const m = await findModule(modules, target);
    if (!m) throw new CliError(`no module matches "${target}"`);
    initial = m;
  }
  // Dynamic import keeps pi-tui (and its native terminal addon) out of the
  // headless commands (setup/voice tools + hidden compatibility commands) and
  // out of the tsup entry graph; a static import would pull the terminal stack
  // into every invocation.
  const { runTui } = await import("./tui/main");
  await runTui(courseRoot, initial, loadUserConfig(), {
    home: opts?.home,
    voice: opts?.voice,
    resume: opts?.resume,
  });
}

const program = new Command("lyceum")
  .description("Socratic tutor & author for self-learning courses")
  .usage("[module] [options]")
  .argument("[module]", "module id, directory, or title to open directly (omit for the TUI home)")
  .option("--voice", "speak the tutor's replies aloud (Sarvam TTS; needs SARVAM_API_KEY)")
  .addHelpText("after", `\n${HELP_FOOTER}`)
  .exitOverride();

// TUI-first: bare `lyceum` opens the home command surface; `lyceum <module>`
// jumps straight into a session. With `--voice` and no module, open the module
// picker (the flag only matters once a session exists).
program.action((moduleArg: string | undefined, opts: { voice?: boolean }) => {
  const home = !moduleArg && !opts.voice;
  return launchTui(moduleArg, { home, voice: opts.voice });
});

/** Append mode: author ONE module by title (find-or-create). Old add/draft logic. */
async function authorSingleModule(
  courseRoot: string,
  title: string,
  provider: ProviderSelection,
  logFile?: string,
): Promise<void> {
  let modules = await resolveCourse(courseRoot);
  let module = (await findModule(modules, title)) ?? null;
  if (!module) {
    const mod = await addModule(courseRoot, { title });
    modules = await resolveCourse(courseRoot);
    module = (await findModule(modules, mod.dir)) ?? null;
  }
  if (!module) throw new CliError(`could not resolve module "${title}"`);
  const session = createAuthorSession({ courseRoot, modules, module, provider });
  const written: string[] = [];
  session.subscribe((e) => {
    if (e.type === "tool-finished" && e.toolName === "write_file" && !e.isError) {
      const details = (e.result as { details?: unknown } | null)?.details;
      if (typeof details === "object" && details !== null && "path" in details) {
        written.push(String((details as { path: unknown }).path));
      }
    }
  });
  if (logFile) session.subscribe(fileLogger(logFile));
  const task = `Author the module now. Title: "${module.title}". Module dir: ${module.dir}.
Follow the order in the policy: tests first, then exercise stub, then README, then run_tests to verify the grader loads. Finish with a summary of what the learner must implement.`;
  console.log(`authoring ${module.dir}…`);
  console.log("waiting for model…");
  const result = await session.run(task);
  console.log("— authoring summary —");
  console.log(result);
  if (written.length) console.log(`Files written: ${written.length}`);
}

function printBuildSummary(result: BuildCourseResult, total: number): void {
  console.log(`${result.drafted}/${total} modules drafted`);
  for (const f of result.failed) console.log(`  failed: ${f.title} — ${f.error}`);
}

// Hidden compatibility command: interactive course building now lives in the
// TUI (`/new`); kept for scripts and advanced flags.
program
  .command("new", { hidden: true })
  .description("generate a course from a course name: clarify → research → plan → author the next module")
  .argument("[course...]", "course name — every word is the name, no quotes needed, e.g. make a docker course (a module title in append mode)")
  .option("--dir <path>", "course directory (default: current directory)")
  .option("--modules <n>", "override the module count (2-8)")
  .option("--yes", "skip clarifying questions")
  .option("--no-research", "skip the web research stage")
  .option("--log", "capture the full model stream to .lyceum/new.log (dev/testing)")
  .action(
    async (
      promptArgs: string[] | undefined,
      opts: { dir?: string; modules?: string; yes?: boolean; research?: boolean; log?: boolean },
    ) => {
      // Variadic positionals are joined into ONE prompt: `lyceum new make a
      // docker course` must not become prompt="make", dir="a" with the rest
      // swallowed (the old two-positional form did exactly that).
      const prompt = (promptArgs ?? []).join(" ");
      const targetDir = opts.dir ?? process.cwd();
      const moduleCount = opts.modules ? Number(opts.modules) : undefined;

      // --log: fresh .lyceum/new.log per run, appended by every stage.
      const logFile = opts.log ? openLogFile(targetDir) : undefined;

      if (!prompt) {
        throw new CliError("new needs a course name — e.g. lyceum new Express routing for beginners");
      }
      const provider = resolveProvider(loadUserConfig().provider);
      if (!provider) throw new CliError("new needs an LLM — set OPENAI_API_KEY or OLLAMA_HOST");
      console.log(`lyceum ${VERSION} — course: "${prompt}" — ${provider.label} (${provider.modelId})`);

      // Resume: an existing checkpoint whose prompt matches re-runs the build
      // for modules still pending/failed (all-drafted = a no-op).
      const existingPlan = loadCoursePlan(targetDir);
      if (existingPlan && existingPlan.prompt === prompt) {
        const left = existingPlan.modules.filter((m) => m.status !== "drafted").length;
        console.log(`resuming ${targetDir} (${left} module(s) left)`);
        const result = await buildCourse({
          provider, limit: 1,
          courseRoot: targetDir,
          outline: existingPlan.outline,
          prompt,
          progress: true,
          logFile,
        });
        printBuildSummary(result, existingPlan.outline.modules.length);
        if (result.failed.length) throw new CliError(`${result.failed.length} module(s) failed — run lyceum resume to continue`);
        if (result.drafted < existingPlan.outline.modules.length) {
          console.log(`next: lyceum resume (${existingPlan.outline.modules.length - result.drafted} module(s) left)`);
        }
        return;
      }

      // Append mode: an existing modules/ dir + a title = author ONE module
      // (old `add`/`draft` semantics folded into `new`).
      if (existsSync(join(targetDir, "modules"))) {
        await authorSingleModule(targetDir, prompt, provider, logFile);
        return;
      }

      // 1. Clarify (--yes skips; the recap feeds the planner).
      let context = prompt;
      if (!opts.yes) {
        console.log("clarifying…");
        console.log("waiting for model…"); // first-token latency can be long; never a silent hang
        const { recap } = await runClarify({ provider, prompt, progress: true, logFile });
        context = clarifiedContext(prompt, recap);
      }

      // 2. Research: always runs (web_search is a required stage); --no-research
      // opts out for cheap/offline runs.
      let research: ResearchReport | null = null;
      if (opts.research !== false) {
        console.log("researching…");
        console.log("waiting for model…");
        const { web_search } = buildAuthorTools({ courseRoot: targetDir, modules: [] });
        research = await runResearch({ provider, prompt: context, courseRoot: targetDir, webSearchTool: web_search, progress: true, logFile });
      }

      // 3. Plan.
      console.log("planning…");
      console.log("waiting for model…");
      const outline = await planCourse({
        provider,
        prompt: context,
        courseRoot: targetDir,
        research,
        moduleCountOverride: moduleCount,
        progress: true,
        logFile,
      });
      saveCoursePlan(newCoursePlan(targetDir, prompt, outline));
      console.log(`planned ${outline.modules.length} modules: ${outline.modules.map((m) => m.title).join(", ")}`);

      // 4. Author the next module (continue-on-error; resume via the checkpoint).
      console.log("authoring…");
      console.log("waiting for model…");
      const result = await buildCourse({ provider, limit: 1, courseRoot: targetDir, outline, prompt, progress: true, logFile });
      printBuildSummary(result, outline.modules.length);
      if (result.failed.length) throw new CliError(`${result.failed.length} module(s) failed — run lyceum resume to continue`);
      if (result.drafted < outline.modules.length) {
        console.log(`next: lyceum resume (${outline.modules.length - result.drafted} module(s) left)`);
      } else {
        console.log(`Open it:  cd ${targetDir} && lyceum`);
      }
    },
  );

program
  .command("web")
  .description("open the tutor in your browser (localhost only)")
  .option("--port <n>", "port to listen on", "4321")
  .action(async (opts: { port: string }) => {
    const { courseRoot } = await loadCourse();
    const { runWeb } = await import("./web");
    await runWeb(courseRoot, Number(opts.port));
  });

// Resume the pending/failed modules of the course checkpoint in the TUI.
program
  .command("resume")
  .description("resume building a course from its next pending module in the TUI")
  .action(async () => {
    const courseRoot = findCourseRoot(process.cwd()) ?? process.cwd();
    const plan = loadCoursePlan(courseRoot);
    if (!plan) {
      throw new CliError("no resumable course found (.lyceum/plan.json). Run `lyceum` and /new <course name> first.");
    }
    const left = plan.modules.filter((m) => m.status !== "drafted").length;
    if (left === 0) {
      throw new CliError("all modules are already drafted — open the course with `lyceum`");
    }
    await launchTui(undefined, { home: true, resume: true });
  });

// Hidden compatibility alias for the old `lyceum run [module]` entry point.
program
  .command("run", { hidden: true })
  .description("launch the Socratic TUI")
  .argument("[module]", "module id, directory, or title to open directly")
  .option("--voice", "speak the tutor's replies aloud (Sarvam TTS; needs SARVAM_API_KEY)")
  .action((moduleArg?: string, opts?: { voice?: boolean }) => launchTui(moduleArg, { voice: opts?.voice }));

program
  .command("speak")
  .description("speak text aloud with Sarvam TTS (Bulbul)")
  .argument("<text...>", "text to speak")
  .option("--lang <code>", "BCP-47 language code (default: SARVAM_TTS_LANGUAGE or en-IN)")
  .option("--speaker <name>", "voice speaker name (default: model default)")
  .option("--model <name>", "TTS model (default: SARVAM_TTS_MODEL or API default bulbul:v3)")
  .action(async (textArgs: string[] | undefined, opts: { lang?: string; speaker?: string; model?: string }) => {
    const text = (textArgs ?? []).join(" ");
    if (!text.trim()) throw new CliError("speak needs text — e.g. lyceum speak hello there");
    try {
      const voice = resolveVoiceOptions(loadUserConfig());
      const clips = await speak(text, {
        ...voice,
        languageCode: opts.lang ?? voice.languageCode,
        speaker: opts.speaker ?? voice.speaker,
        model: opts.model ?? voice.model,
      });
      console.log(`spoke ${text.length} chars (${clips.length} clip${clips.length === 1 ? "" : "s"})`);
    } catch (err) {
      throw new CliError((err as Error).message);
    }
  });

program
  .command("transcribe")
  .description("transcribe an audio file with Sarvam Saaras STT")
  .argument("<file>", "audio file (wav/mp3/ogg/flac/m4a/webm, up to 30 seconds)")
  .option("--lang <code>", "BCP-47 language code (default: SARVAM_STT_LANGUAGE or auto-detect)")
  .option("--model <name>", "STT model (default: SARVAM_STT_MODEL or saaras:v4)")
  .option("--mode <mode>", "transcribe | translate | verbatim | translit | codemix")
  .action(
    async (
      file: string,
      opts: { lang?: string; model?: string; mode?: string },
    ) => {
      try {
        const stt = resolveTranscribeOptions(loadUserConfig());
        const result = await transcribeFile(file, {
          ...stt,
          languageCode: opts.lang ?? stt.languageCode,
          model: opts.model ?? stt.model,
          mode: opts.mode ?? stt.mode,
        });
        console.log(result.transcript);
      } catch (err) {
        throw new CliError((err as Error).message);
      }
    },
  );

program
  .command("listen")
  .description("record a short clip from the microphone and transcribe it (Sarvam Saaras STT)")
  .option("--seconds <n>", `recording length in seconds (1-${MAX_STT_SECONDS}, default 8)`, "8")
  .option("--lang <code>", "BCP-47 language code (default: SARVAM_STT_LANGUAGE or auto-detect)")
  .option("--model <name>", "STT model (default: SARVAM_STT_MODEL or saaras:v4)")
  .option("--mode <mode>", "transcribe | translate | verbatim | translit | codemix")
  .action(
    async (opts: { seconds?: string; lang?: string; model?: string; mode?: string }) => {
      const seconds = Number(opts.seconds ?? 8);
      if (!Number.isFinite(seconds) || seconds < 1) {
        throw new CliError("--seconds must be a number >= 1");
      }
      const duration = Math.max(1, Math.min(seconds, MAX_STT_SECONDS));
      try {
        const stt = resolveTranscribeOptions(loadUserConfig());
        console.log(`recording ${duration}s — speak now…`);
        const clip = await recordAudio(duration);
        console.log("transcribing… (Saaras STT)");
        const result = await transcribeAudio(clip.audio, {
          ...stt,
          languageCode: opts.lang ?? stt.languageCode,
          model: opts.model ?? stt.model,
          mode: opts.mode ?? stt.mode,
          filename: clip.filename,
          mimeType: clip.mimeType,
        });
        if (!result.transcript) throw new CliError("no speech detected");
        console.log(result.transcript);
      } catch (err) {
        if (err instanceof CliError) throw err;
        throw new CliError((err as Error).message);
      }
    },
  );

// Hidden compatibility command: `/list` in the TUI is canonical.
program
  .command("list", { hidden: true })
  .description("list the course modules")
  .action(async () => {
    const { modules } = await loadCourse();
    for (const m of modules) {
      console.log(`${m.id}  ${m.title.padEnd(28)} ${m.layout}  ${m.moduleDir}`);
    }
  });

// Hidden compatibility command: `/provider` in the TUI is canonical.
program
  .command("provider", { hidden: true })
  .description("show the resolved LLM provider")
  .action(() => {
    const p = resolveProvider(loadUserConfig().provider);
    console.log(p ? `provider=${p.label} model=${p.modelId} base=${p.baseUrl}` : "none configured");
  });

program
  .command("models [provider]")
  .description("list compatible models.dev providers or a provider’s models (default first)")
  .option("--refresh", "refresh the cached catalog now")
  .action(async (name: string | undefined, options: { refresh?: boolean }) => {
    const catalog = await loadCatalog(options.refresh);
    if (!name) {
      console.log(Object.keys(catalog).sort().join("\n"));
      return;
    }
    if (!Object.hasOwn(catalog, name)) throw new CliError("Unknown provider. Run lyceum models.");
    console.log(catalog[name].models.join("\n"));
  });

program
  .command("setup")
  .description("write the user config to the XDG config dir (~/.config/lyceum/config.json)")
  .option("--key-only", "save just an OpenAI or OpenRouter API key and use provider defaults")
  .addOption(new Option("--provider <name>", "choose a provider from lyceum models").conflicts("keyOnly"))
  .option("--model <id>", "select a model for the named provider")
  .action(async (options: { keyOnly?: boolean; provider?: string; model?: string }) => {
    if (options.model && !options.provider) throw new CliError("--model requires --provider");
    const config = await runSetup(options.keyOnly, options.provider, options.model);
    const fresh = loadUserConfig();
    const p = resolveProvider(fresh.provider);
    console.log(`wrote ${config.dir}/config.json`);
    console.log(p ? `resolved provider: ${p.label} model=${p.modelId} base=${p.baseUrl}` : "resolved provider: none (env vars win over config)");
  });

async function main(): Promise<void> {
  try {
    await program.parseAsync();
  } catch (err) {
    if (err instanceof CommanderError) {
      // commander writes its own error/help output before throwing, so only
      // the exit code needs to be set here. --help is a normal exit.
      process.exitCode = err.code === "commander.helpDisplayed" ? 0 : (err.exitCode ?? 1);
      return;
    }
    if (err instanceof CliError) {
      console.error(`lyceum: ${err.message}`);
      process.exitCode = err.exitCode;
      return;
    }
    console.error(`lyceum: ${(err as Error).message}`);
    process.exitCode = 1;
  }
}

void main();

/** --log: truncate (or create) .lyceum/new.log for full-stream capture. */
function openLogFile(courseRoot: string): string {
  const dir = join(courseRoot, ".lyceum");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "new.log");
  writeFileSync(path, ""); // fresh run = fresh log
  return path;
}
