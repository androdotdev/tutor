// Lyceum TUI on @earendil-works/pi-tui: home command surface -> module picker -> Socratic chat session.
import {
  Container,
  Input,
  Markdown,
  SelectList,
  Text,
  truncateToWidth,
  visibleWidth,
  type Component,
  type SelectItem,
  type TUI,
} from "@earendil-works/pi-tui";
import type { ModuleDesc } from "@tutor/shared";
import type { TutorSession, TutorRuntimeEvent } from "@tutor/agents";
import type { ProviderSelection } from "@tutor/llms";
import {
  MAX_STT_SECONDS,
  MicRecorder,
  speak,
  transcribeAudio,
  type RecordedAudio,
  type SpeechOptions,
  type TranscriptionOptions,
  type TranscriptionResult,
} from "@tutor/voice";
import { join } from "node:path";
import { homedir } from "node:os";
import { markdownTheme, selectTheme, style } from "./theme";
import { CommandInput } from "./commands";
import { BuildRunner } from "./build";
import { openTreeOverlay, rewindHistoryFile } from "./tree";

function formatVerboseError(err: unknown): string {
  const base = err instanceof Error ? err : new Error(String(err));
  const msg = base.message.trim();
  // Provider enrichment already embeds ` — label model @ base · HTTP 500 · body · request-id` — keep it whole,
  // but keep the status line readable: trim to ~300 chars and point at the log.
  const logHint = (() => {
    const baseDir = process.env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
    return join(baseDir, "lyceum", "logs", "chat.log");
  })();
  const full = `${msg} — log: ${logHint}`;
  return full.length > 420 ? `${full.slice(0, 420)}…` : full;
}

export interface LyceumAppOptions {
  courseRoot: string;
  modules: ModuleDesc[];
  /** Null when home opens without a configured LLM (fresh folder, no key). */
  provider: ProviderSelection | null;
  makeSession: (module: ModuleDesc, provider: ProviderSelection | null) => TutorSession;
  /** Open a session immediately instead of the module picker. */
  initialModule?: ModuleDesc;
  /** Bare `lyceum` opens the home command surface; `--voice` opens the picker. */
  initialView?: "home" | "picker";
  /** `lyceum resume` opened the home surface to continue the build automatically. */
  autoResume?: boolean;
  /** Speak tutor replies aloud via Sarvam TTS (`--voice`). */
  voice?: boolean;
  /** Resolved Sarvam TTS settings (config + env) for --voice. */
  voiceOptions?: SpeechOptions;
  /** Resolved Sarvam STT settings (config + env) for Ctrl+R / /mic. */
  transcribeOptions?: TranscriptionOptions;
  onQuit: () => void;
}

type ChatLine = { who: "user" | "assistant" | "note"; text: string };

/** Minimal recorder contract used by the session (tests inject a fake). */
export interface SessionVoiceInput {
  readonly recording?: boolean;
  start(): Promise<void>;
  stop(): Promise<RecordedAudio>;
  cancel(): Promise<void>;
}

const userPrefix = "you » ";
const notePrefix = "· ";

/**
 * Unbounded, append-only transcript rendered into the terminal's main screen
 * and scrollback (official pi-tui TuiMainScreen). Settled lines are FINAL;
 * the streaming reply is a mutable suffix that repaints in place until commit.
 *
 * Render contract:
 * - render(): the FULL line array, cached per width — the same array reference
 *   comes back while content is unchanged, and settled row strings keep their
 *   identity across live deltas, so TuiMainScreen reuses unchanged rows.
 */
export class Transcript implements Component {
  private renderers: Array<{ who: ChatLine["who"]; renderer: Component }> = [];
  private live: Markdown | null = null;
  private liveText: string | null = null;
  /** Settled rows cached per render width; cleared when content changes. */
  private settledCache = new Map<number, string[]>();
  /** Full-frame cache: the same reference is returned while (width, content) is unchanged. */
  private frameCache: { width: number; rows: readonly string[] } | null = null;

  add(line: ChatLine): void {
    if (line.who === "assistant") {
      this.renderers.push({ who: "assistant", renderer: new Markdown(line.text, 0, 0, markdownTheme) });
    } else {
      const prefix = line.who === "user" ? userPrefix : notePrefix;
      this.renderers.push({
        who: line.who,
        renderer: new Text(line.who === "note" ? style.dim(prefix + line.text) : prefix + line.text, 0, 0),
      });
    }
    this.settledCache.clear();
    this.frameCache = null;
  }

  /** Append a pre-styled component block (e.g. the home banner) to the tape. */
  addBlock(renderer: Component): void {
    this.renderers.push({ who: "note", renderer });
    this.settledCache.clear();
    this.frameCache = null;
  }

  /** Update the in-flight assistant stream (accumulatedText per delta). */
  setLive(text: string): void {
    this.liveText = text;
    if (this.live) {
      this.live.setText(text);
    } else {
      this.live = new Markdown(text, 0, 0, markdownTheme);
    }
    this.frameCache = null;
  }

  /** Promote the streaming reply to a settled assistant message. */
  commitLive(): void {
    if (this.liveText === null || !this.live) return;
    this.renderers.push({ who: "assistant", renderer: this.live });
    this.live = null;
    this.liveText = null;
    this.settledCache.clear();
    this.frameCache = null;
  }

  /** Discard the partial stream (e.g. run failed mid-generation). */
  dropLive(): void {
    this.live = null;
    this.liveText = null;
    this.frameCache = null;
  }

  render(width: number): readonly string[] {
    const cached = this.frameCache;
    if (cached && cached.width === width) return cached.rows;
    const settled = this.settledRows(width);
    const rows = this.live ? [...settled, ...this.live.render(width)] : settled;
    this.frameCache = { width, rows };
    return rows;
  }

  invalidate(): void {
    this.settledCache.clear();
    this.frameCache = null;
  }

  private settledRows(width: number): readonly string[] {
    const cached = this.settledCache.get(width);
    if (cached) return cached;
    const rows: string[] = [];
    for (const { renderer } of this.renderers) rows.push(...renderer.render(width));
    this.settledCache.set(width, rows);
    return rows;
  }
}

/** Chat view: transcript + status line + single-line input. */
export class SessionView extends Container {
  readonly transcript = new Transcript();
  private readonly tui: TUI;
  private readonly status = new Text("", 0, 0);
  private readonly input: CommandInput;
  private readonly session: TutorSession;
  private readonly module: ModuleDesc;
  private readonly onBack: () => void;
  private readonly onRewind: (index: number) => void;
  private readonly voice: boolean;
  private readonly speakOptions: SpeechOptions;
  private readonly transcribeOptions: TranscriptionOptions;
  private readonly createRecorder: () => SessionVoiceInput;
  private readonly transcribe: (audio: Uint8Array, opts: TranscriptionOptions) => Promise<TranscriptionResult>;
  private busy = false;
  private recorder: SessionVoiceInput | null = null;
  private recording = false;
  private starting = false;
  private transcribing = false;
  private disposed = false;
  private recordTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    tui: TUI,
    opts: {
      provider?: ProviderSelection | null;
      change?: (p: ProviderSelection, note: string) => void;
      session: TutorSession;
      module: ModuleDesc;
      onBack: () => void;
      /** /tree pick: rewind the session history to this turn index (inclusive). */
      onRewind: (index: number) => void;
      /** Optional note appended after history replay (e.g. "rewound"). */
      note?: string;
      /** Speak each completed tutor reply via Sarvam TTS. */
      voice?: boolean;
      /** Resolved Sarvam TTS settings (config + env). */
      speakOptions?: SpeechOptions;
      /** Resolved Sarvam STT settings (config + env) for Ctrl+R / /mic. */
      transcribeOptions?: TranscriptionOptions;
      /** Recorder factory (tests inject a fake). */
      createRecorder?: () => SessionVoiceInput;
      /** Transcription function (tests inject a fake). */
      transcribe?: (audio: Uint8Array, opts: TranscriptionOptions) => Promise<TranscriptionResult>;
    },
  ) {
    super();
    this.tui = tui;
    this.session = opts.session;
    this.module = opts.module;
    this.onBack = opts.onBack;
    this.onRewind = opts.onRewind;
    this.voice = opts.voice ?? false;
    this.speakOptions = opts.speakOptions ?? {};
    this.transcribeOptions = opts.transcribeOptions ?? {};
    this.createRecorder =
      opts.createRecorder ?? (() => new MicRecorder({ maxSeconds: MAX_STT_SECONDS }));
    this.transcribe =
      opts.transcribe ?? ((audio, options) => transcribeAudio(audio, options));

    this.input = new CommandInput({
      prompt: style.bold(userPrefix.trimEnd() + " "),
      current: () => opts.provider ?? null,
      disabled: () => this.busy || this.recording || this.starting || this.transcribing,
      refresh: () => tui.requestRender(),
      note: text => { this.transcript.add({ who: "note", text }); tui.requestRender(); },
      submit: value => void this.submit(value),
      change: (provider, note) => opts.change?.(provider, note),
    });
    this.input.onEscape = () => {
      if (this.recorder) {
        void this.cancelVoiceInput();
      } else if (this.busy) {
        this.session.abort("student stopped");
      } else {
        this.onBack();
      }
    };

    this.addChild(this.transcript);
    this.addChild(this.status);
    this.addChild(this.input);
    this.setIdleStatus();

    this.transcript.add({
      who: "note",
      text: `Module ${this.module.id} — ${this.module.title}. Describe what you're stuck on, or ask the coach to read the exercise or run the tests.`,
    });
    // Resumed session: replay the stored conversation so the transcript (and
    // the learner) pick up where they left off.
    for (const turn of this.session.historyTurns) {
      this.transcript.add({ who: turn.who, text: turn.text });
    }
    if (opts.note) this.transcript.add({ who: "note", text: opts.note });
    this.session.subscribe((event) => this.onEvent(event));
  }

  /** The component that owns keyboard input while this view is active. */
  get focusable(): Input {
    return this.input;
  }

  private setIdleStatus(): void {
    this.status.setText(
      style.dim("Ask the coach — Enter sends · Ctrl+R voice · /tree rewinds · Esc stops (or back) · Ctrl+C quits"),
    );
  }

  private setBusyStatus(): void {
    this.status.setText(style.yellow("coach is thinking — run_tests may execute… (Esc to stop)"));
  }
  private onEvent(event: TutorRuntimeEvent): void {
    switch (event.type) {
      case "assistant-text-delta":
        this.transcript.setLive(event.accumulatedText);
        break;
      case "run-finished":
        this.transcript.commitLive();
        break;
      case "run-failed":
        this.transcript.dropLive();
        this.status.setText(style.red(`coach run failed — ${formatVerboseError(event.error)} — Enter to retry`));
        break;
      case "tool-started":
        if (event.toolName === "run_tests") {
          this.status.setText(style.blue("running the module's tests…"));
        }
        break;
      case "tool-finished":
        if (event.toolName === "run_tests") {
          this.status.setText(style.dim("tests finished — output relayed above"));
        }
        break;
      default:
        return;
    }
    this.tui.requestRender();
  }

  /**
   * Ctrl+R / `/mic`: start recording, or stop + transcribe via Saaras and send
   * the transcript as the next learner message. Returns true when this view
   * handled the key (so the TUI consumes it).
   */
  toggleVoiceInput(): boolean {
    if (this.input.enteringKey) return false;
    if (this.recording) {
      void this.stopVoiceInput();
      return true;
    }
    if (this.starting) return true;
    if (this.busy || this.transcribing) {
      this.transcript.add({
        who: "note",
        text: this.busy
          ? "coach is thinking — wait or Esc to stop before using voice"
          : "already transcribing — one moment",
      });
      this.tui.requestRender();
      return true;
    }
    void this.startVoiceInput();
    return true;
  }

  private async startVoiceInput(): Promise<void> {
    this.starting = true;
    const recorder = this.createRecorder();
    try {
      await recorder.start();
    } catch (err) {
      this.starting = false;
      await recorder.cancel().catch(() => {});
      if (this.disposed) return;
      this.transcript.add({ who: "note", text: `mic error: ${(err as Error).message}` });
      this.setIdleStatus();
      this.tui.requestRender();
      return;
    }
    this.starting = false;
    if (this.disposed || this.busy || this.recording) {
      await recorder.cancel().catch(() => {});
      return;
    }
    this.recorder = recorder;
    this.recording = true;
    this.status.setText(
      style.red(`● recording — Ctrl+R or Enter to stop · Esc cancels (max ${MAX_STT_SECONDS}s)`),
    );
    this.tui.requestRender();
    this.recordTimer = setTimeout(() => {
      void this.stopVoiceInput();
    }, MAX_STT_SECONDS * 1000);
  }

  private async stopVoiceInput(): Promise<void> {
    const recorder = this.recorder;
    if (!recorder) return;
    this.recorder = null;
    this.recording = false;
    if (this.recordTimer) {
      clearTimeout(this.recordTimer);
      this.recordTimer = null;
    }
    this.transcribing = true;
    this.status.setText(style.yellow("transcribing… (Saaras STT)"));
    this.tui.requestRender();
    try {
      const clip = await recorder.stop();
      const result = await this.transcribe(clip.audio, {
        ...this.transcribeOptions,
        filename: clip.filename,
        mimeType: clip.mimeType,
      });
      const text = result.transcript.trim();
      this.transcribing = false;
      if (!text) {
        this.transcript.add({ who: "note", text: "no speech detected — try again with Ctrl+R" });
        this.setIdleStatus();
        this.tui.requestRender();
        return;
      }
      this.setIdleStatus();
      await this.submit(text);
    } catch (err) {
      this.transcribing = false;
      this.transcript.add({ who: "note", text: `voice input error: ${formatVerboseError(err)}` });
      this.setIdleStatus();
      this.tui.requestRender();
    }
  }

  private async cancelVoiceInput(): Promise<void> {
    const recorder = this.recorder;
    this.recorder = null;
    this.recording = false;
    if (this.recordTimer) {
      clearTimeout(this.recordTimer);
      this.recordTimer = null;
    }
    if (recorder) await recorder.cancel().catch(() => {});
    this.transcript.add({ who: "note", text: "recording cancelled" });
    this.setIdleStatus();
    this.tui.requestRender();
  }

  /** Stop a recording when the view is swapped out. */
  cancelPendingVoice(): void {
    this.disposed = true;
    if (this.recorder) void this.cancelVoiceInput();
  }

  private async submit(value: string): Promise<void> {
    if (this.recording) {
      await this.stopVoiceInput();
      return;
    }
    const text = value.trim();
    if (!text) return;
    this.input.setValue("");
    this.transcript.add({ who: "user", text });
    if (text === "/tree") {
      this.openTree();
      return;
    }
    if (text === "/mic") {
      this.toggleVoiceInput();
      return;
    }
    if (this.busy) return;
    this.busy = true;
    this.setBusyStatus();
    this.tui.requestRender();
    try {
      // Events (run-finished) commit the streamed reply; ask() only throws on
      // genuinely failed runs, which surface as an error note below.
      const answer = await this.session.ask(text);
      if (this.voice && answer.trim()) {
        this.status.setText(style.yellow("speaking reply… (Sarvam TTS)"));
        this.tui.requestRender();
        try {
          await speak(answer, this.speakOptions);
        } catch (err) {
          this.transcript.add({ who: "note", text: `voice error: ${(err as Error).message}` });
        }
      }
    } catch (err) {
      this.transcript.add({ who: "note", text: `coach error: ${formatVerboseError(err)}` });
    } finally {
      this.busy = false;
      this.setIdleStatus();
      this.tui.requestRender();
    }
  }

  /** /tree: fullscreen turn picker; a pick rewinds the session to that turn. */
  private openTree(): void {
    if (this.busy) {
      this.transcript.add({
        who: "note",
        text: "coach is thinking — press Esc to stop, then /tree to rewind",
      });
      this.tui.requestRender();
      return;
    }
    const turns = this.session.historyTurns;
    if (turns.length < 2) {
      this.transcript.add({ who: "note", text: "no earlier turns to rewind to" });
      this.tui.requestRender();
      return;
    }
    openTreeOverlay(this.tui, turns, (index) => this.onRewind(index));
  }
}

/**
 * Slash-command dispatch for the home surface. Pure: returns the note lines to
 * append to the transcript, so the commands are testable without a TUI.
 */
export function runHomeCommand(
  value: string,
  ctx: { modules: ModuleDesc[]; provider: ProviderSelection | null },
): string[] {
  const name = value.trim().split(/\s+/)[0];
  switch (name) {
    case "/list":
      if (!ctx.modules.length) {
        return ["no modules found — /new <course name> builds a course here"];
      }
      return [
        "modules:",
        ...ctx.modules.map((m) => `  ${m.id} — ${m.title} (${m.layout} · ${m.moduleDir})`),
        "open one: lyceum <module>",
      ];
    case "/provider": {
      const p = ctx.provider;
      return p ? [`provider: ${p.label} · ${p.modelId} · ${p.baseUrl}`] : ["provider: none configured — set OPENAI_API_KEY or OLLAMA_HOST"];
    }
    case "/help":
      return [
        "commands: /new — build a course · /resume — continue from the next module · /list — course modules · /provider — connect · /model — switch models · /help — this list",
        "open a module: lyceum <module>",
      ];
    default:
      return [`unknown command: ${name} — try /help`];
  }
}

function displayPath(path: string): string {
  const home = homedir();
  if (path === home) return "~";
  if (path.startsWith(home + "/")) return `~${path.slice(home.length)}`;
  return path;
}

/** Branded home header: identity, course context, and the command palette. */
class HomeBanner implements Component {
  private readonly cache = new Map<number, string[]>();

  constructor(
    private readonly opts: {
      courseRoot: string;
      modules: ModuleDesc[];
      provider: ProviderSelection | null;
    },
  ) {}

  invalidate(): void {
    this.cache.clear();
  }

  render(width: number): readonly string[] {
    const w = Math.max(24, width);
    const cached = this.cache.get(w);
    if (cached) return cached;

    const rows: string[] = [];
    const pad = Math.max(4, w - 4);
    rows.push(
      truncateToWidth(
        `  ${style.cyan("◆")} ${style.bold("lyceum")}  ${style.dim("Socratic tutor for self-learning courses")}`,
        w,
      ),
    );
    rows.push("");
    rows.push(`  ${style.dim(truncateToWidth(displayPath(this.opts.courseRoot), pad))}`);
    const meta = [
      this.opts.modules.length === 0
        ? "new course folder"
        : `${this.opts.modules.length} module${this.opts.modules.length === 1 ? "" : "s"}`,
      this.opts.provider
        ? `${this.opts.provider.label} · ${this.opts.provider.modelId}`
        : "no LLM configured — type /provider",
    ];
    rows.push(`  ${style.dim(truncateToWidth(meta.join("  ·  "), pad))}`);
    rows.push("");
    rows.push(style.dim(`  ${"─".repeat(Math.max(8, w - 4))}`));
    rows.push("");

    const commands: Array<[string, string, string]> = [
      ["/new", "<course name>", "build a course here"],
      ["/resume", "", "continue from the next module"],
      ["/list", "", "browse modules"],
      ["/provider", "", "search and connect an LLM"],
      ["/model", "", "search and switch models"],
      ["/help", "", "commands and keys"],
    ];
    const labels = commands.map(([cmd, arg]) => (arg ? `${cmd} ${arg}` : cmd));
    const labelWidth = Math.max(...labels.map((l) => visibleWidth(l)));
    for (let i = 0; i < commands.length; i++) {
      const [cmd, arg, desc] = commands[i];
      const label = style.cyan(cmd) + (arg ? ` ${style.dim(arg)}` : "");
      const gap = " ".repeat(labelWidth - visibleWidth(labels[i]) + 3);
      rows.push(`  ${label}${gap}${style.dim(desc)}`);
    }
    rows.push("");
    const hint = this.opts.modules.length
      ? "open a module directly: lyceum <module>  ·  /list shows ids"
      : "start with /new <course name> — clarify, research, plan, author";
    rows.push(`  ${style.dim(truncateToWidth(hint, pad))}`);
    rows.push("");
    this.cache.set(w, rows);
    return rows;
  }
}

/** Home command surface: branded welcome + notes transcript + input line. */
export class HomeView extends Container {
  readonly transcript = new Transcript();
  private readonly tui: TUI;
  private readonly status = new Text("", 2, 0);
  private readonly input: CommandInput;
  private readonly modules: ModuleDesc[];
  private provider: ProviderSelection | null;
  private readonly onQuit: () => void;
  private readonly runner: BuildRunner;
  private readonly idleStatus = style.dim("Esc quit  ·  Ctrl+C quit");

  constructor(
    tui: TUI,
    opts: { modules: ModuleDesc[]; provider: ProviderSelection | null; change?: (p: ProviderSelection) => void; courseRoot: string; onQuit: () => void },
  ) {
    super();
    this.tui = tui;
    this.modules = opts.modules;
    this.provider = opts.provider;
    this.onQuit = opts.onQuit;

    const banner = new HomeBanner(opts);
    this.input = new CommandInput({
      prompt: style.cyan("  ❯ "), home: true,
      current: () => this.provider,
      disabled: () => this.runner.running,
      refresh: () => tui.requestRender(),
      submit: value => this.submit(value),
      note: text => { this.transcript.add({ who: "note", text }); tui.requestRender(); },
      change: (provider, note) => {
        this.provider = opts.provider = provider;
        opts.change?.(provider);
        banner.invalidate();
        this.transcript.add({ who: "note", text: note });
      },
    });
    this.input.onEscape = () => {
      if (this.runner.running) {
        this.runner.interrupt();
        this.tui.requestRender();
      } else {
        this.onQuit();
      }
    };
    this.runner = new BuildRunner({
      courseRoot: opts.courseRoot,
      get provider() { return opts.provider; },
      transcript: this.transcript,
      onStatus: (text) => {
        this.status.setText(text);
        this.tui.requestRender();
      },
      idleStatus: this.idleStatus,
    });

    this.addChild(this.transcript);
    this.addChild(this.status);
    this.addChild(this.input);

    this.transcript.addBlock(banner);
    this.status.setText(this.idleStatus);
  }

  /** The component that owns keyboard input while this view is active. */
  get focusable(): Input {
    return this.input;
  }

  /** `lyceum resume`: continue building from the next pending/failed module. */
  startResume(): void {
    void this.runner.startResume();
  }

  private submit(value: string): void {
    const text = value.trim();
    if (!text) return;
    this.input.setValue("");
    this.transcript.add({ who: "user", text });
    if (this.runner.running) {
      this.runner.submit(text);
      this.tui.requestRender();
      return;
    }
    if (text.startsWith("/")) {
      if (text === "/new" || text.startsWith("/new ")) {
        const prompt = text.slice(4).trim();
        if (!prompt) {
          this.transcript.add({
            who: "note",
            text: "usage: /new <course name> — e.g. /new make a docker course",
          });
        } else {
          void this.runner.start(prompt);
        }
      } else if (text === "/resume") {
        this.runner.startResume();
      } else {
        for (const note of runHomeCommand(text, { modules: this.modules, provider: this.provider })) {
          this.transcript.add({ who: "note", text: note });
        }
      }
    } else {
      this.transcript.add({
        who: "note",
        text: "home has no chat — `lyceum <module>` opens a module session (type /help)",
      });
    }
    this.tui.requestRender();
  }
}

/** Module picker: SelectList with type-to-filter. */
export class ModuleListView extends Container {
  private readonly list: SelectList;

  constructor(tui: TUI, modules: ModuleDesc[], onPick: (module: ModuleDesc) => void, onCancel: () => void) {
    super();
    const items: SelectItem[] = modules.map((m, i) => ({
      value: String(i),
      label: `${m.id}  ${m.title}`,
      description: `${m.layout} · ${m.moduleDir}`,
    }));
    this.list = new SelectList(items, Math.max(3, tui.terminal.rows - 3), selectTheme);
    this.list.onSelect = (item) => {
      const m = modules[Number(item.value)];
      if (m) onPick(m);
    };
    this.list.onCancel = onCancel;
    this.addChild(this.list);
  }

  get focusable(): SelectList {
    return this.list;
  }
}

/** Root view switcher: module list <-> session. */
export class LyceumApp extends Container {
  private view: HomeView | ModuleListView | SessionView | null = null;
  private readonly tui: TUI;
  private readonly opts: LyceumAppOptions;

  constructor(tui: TUI, opts: LyceumAppOptions) {
    super();
    this.tui = tui;
    this.opts = opts;
    if (opts.initialModule) {
      this.openSession(opts.initialModule);
    } else if (opts.initialView === "home") {
      this.showHome();
      if (opts.autoResume) (this.view as HomeView).startResume();
    } else {
      this.showList();
    }
  }

  /** The currently focused input surface (for setFocus). */
  get focusable(): Component | null {
    return this.view?.focusable ?? null;
  }

  /** Ctrl+R from the global input listener: toggle mic capture in a session. */
  toggleVoiceInput(): boolean {
    if (this.view instanceof SessionView) return this.view.toggleVoiceInput();
    return false;
  }

  showHome(): void {
    this.swap(
      new HomeView(this.tui, {
        modules: this.opts.modules,
        provider: this.opts.provider,
        change: provider => { this.opts.provider = provider; },
        courseRoot: this.opts.courseRoot,
        onQuit: this.opts.onQuit,
      }),
    );
  }

  showList(): void {
    this.swap(
      new ModuleListView(this.tui, this.opts.modules, (m) => this.openSession(m), this.opts.onQuit),
    );
  }

  openSession(module: ModuleDesc, note?: string): void {
    this.swap(
      new SessionView(this.tui, {
        provider: this.opts.provider,
        change: (provider, message) => {
          this.opts.provider = provider;
          this.openSession(module, message);
        },
        session: this.opts.makeSession(module, this.opts.provider),
        module,
        onBack: () => this.showList(),
        onRewind: (index) => this.rewindSession(module, index),
        note,
        voice: this.opts.voice,
        speakOptions: this.opts.voiceOptions,
        transcribeOptions: this.opts.transcribeOptions,
      }),
    );
  }

  /** /tree pick: truncate the history file at `index` and rebuild the session. */
  private rewindSession(module: ModuleDesc, index: number): void {
    const historyFile = join(this.opts.courseRoot, "session", `${module.id}.json`);
    const { original, kept } = rewindHistoryFile(historyFile, index);
    if (original === 0) return;
    // Recreates: loads the truncated file, replays the transcript, then notes
    // the cut.
    this.openSession(module, `↩ rewound to ${kept} of ${original} turns`);
  }

  private swap(view: HomeView | ModuleListView | SessionView): void {
    if (this.view instanceof SessionView) this.view.cancelPendingVoice();
    this.clear();
    this.view = view;
    this.addChild(view);
    const focusable = view.focusable;
    if (focusable) this.tui.setFocus(focusable);
    this.tui.requestRender();
  }
}
