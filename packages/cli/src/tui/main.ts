import { Key, matchesKey, ProcessTerminal, Text, TuiMainScreen, type TUI } from "@earendil-works/pi-tui";
import { appendFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ModuleDesc } from "@tutor/shared";
import { resolveCourse } from "@tutor/shared";
import { resolveProvider } from "@tutor/llms";
import { createTutorSession } from "@tutor/agents";
import { fileLogger } from "@tutor/agents";
import { chatLogPath, resolveTranscribeOptions, resolveVoiceOptions } from "../config";
import type { UserConfig } from "../config";
import { LyceumApp } from "./App";
import { style } from "./theme";

export async function runTui(
  courseRoot: string,
  initialModule: ModuleDesc | undefined,
  userConfig: UserConfig,
  opts?: { home?: boolean; voice?: boolean; resume?: boolean },
): Promise<void> {
  const modules = await resolveCourse(courseRoot);
  // Home works without modules (fresh course-building folder); the picker and
  // direct module sessions need a real course.
  if (!modules.length && !opts?.home) throw new Error(`no modules found under ${courseRoot}/modules`);

  const provider = resolveProvider(userConfig.provider);
  if (!provider && !opts?.home) {
    throw new Error(
      "no LLM provider configured: set OPENAI_API_KEY (or OPENAI_BASE_URL) or OLLAMA_HOST",
    );
  }

  const tui: TUI = new TuiMainScreen(new ProcessTerminal());
  if (!opts?.home) {
    tui.addChild(
      new Text(
        `${style.cyan("◆")} ${style.bold("lyceum")}  ${style.dim("Socratic tutor for self-learning courses")}`,
        2,
        0,
      ),
    );
  }

  const app = new LyceumApp(tui, {
    courseRoot,
    modules,
    provider,
    initialModule,
    initialView: opts?.home ? "home" : "picker",
    autoResume: opts?.resume,
    voice: opts?.voice,
    voiceOptions: resolveVoiceOptions(userConfig),
    transcribeOptions: resolveTranscribeOptions(userConfig),
    makeSession: (module, provider) => {
      if (!provider) throw new Error("no LLM provider configured");
      const session = createTutorSession({
        courseRoot,
        modules,
        module,
        provider,
        userPrompt: userConfig.systemPrompt,
        skillsDir: userConfig.skillsDir,
        historyFile: join(courseRoot, "session", `${module.id}.json`),
      });
      // Chat observability: every `/run` turn is appended to
      // `$XDG_STATE_HOME/lyceum/logs/chat.log` (or ~/.local/state/lyceum/logs/chat.log).
      // Best-effort — a log failure never breaks the chat.
      try {
        const logPath = chatLogPath();
        // Rotate the global chat log if it has grown too large (keep it bounded).
        try {
          const st = statSync(logPath);
          if (st.size > 5 * 1024 * 1024) writeFileSync(logPath, "");
        } catch {
          /* missing file — will be created by fileLogger */
        }
        const header = `\n=== ${new Date().toISOString()} run ${module.id} ${courseRoot} provider=${provider.label} model=${provider.modelId} ===\n`;
        const logger = fileLogger(logPath);
        try {
          appendFileSync(logPath, header);
        } catch {
          /* header is best-effort */
        }
        session.subscribe(logger);
      } catch {
        /* logger setup is best-effort */
      }
      return session;
    },
    onQuit: quit,
  });
  tui.addChild(app);

  let exiting = false;
  function quit(): void {
    if (exiting) return;
    exiting = true;
    try {
      tui.stop();
    } finally {
      process.exit(0);
    }
  }

  // Global bindings that must work regardless of focus. Listeners run before the
  // focused component; { consume: true } stops the key from reaching it.
  // Scrolling is native: the transcript commits to terminal scrollback, so
  // Shift+↑/↓ and friends are handled by tmux/the terminal, not here.
  tui.addInputListener((data) => {
    if (matchesKey(data, Key.ctrl("c"))) {
      quit();
      return { consume: true };
    }
    if (matchesKey(data, Key.ctrl("r"))) {
      return app.toggleVoiceInput() ? { consume: true } : undefined;
    }
    return undefined;
  });

  tui.start();
}
