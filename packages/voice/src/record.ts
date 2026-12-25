// Microphone capture for Sarvam Saaras STT.
//
// `MicRecorder` records one clip to a temporary 16 kHz mono WAV file using
// the OS recorder that is actually installed (arecord / parec / pw-record /
// ffmpeg on Linux, ffmpeg / rec on macOS). Call `start()`, then `stop()` to
// finish the WAV and read the bytes; `cancel()` aborts and cleans up.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_STT_SECONDS } from "./transcribe";

export interface RecorderCommand {
  command: string;
  args: string[];
}

export interface RecordedAudio {
  audio: Buffer;
  mimeType: string;
  filename: string;
}

export interface MicRecorderOptions {
  /** Maximum clip length in seconds (capped at Sarvam's 30s REST limit). */
  maxSeconds?: number;
  /** Explicit output path; defaults to a temp directory cleaned up on stop/cancel. */
  filePath?: string;
  /** Override the recorder command (tests / custom audio backends). */
  command?: RecorderCommand;
  /** Override the sample rate written by the command (default 16000). */
  sampleRate?: number;
  /** How long start() waits for an immediate recorder failure before accepting. */
  startupCheckMs?: number;
}

/**
 * Candidate recorder commands, best first. All write a 16 kHz mono WAV file
 * to `file`. `arecord` and `parec`/`pw-record` are Linux-specific; macOS uses
 * `ffmpeg` (avfoundation) or sox's `rec`.
 */
export function recorderCandidates(
  file: string,
  maxSeconds: number,
  platform: NodeJS.Platform = process.platform,
  sampleRate = 16000,
): RecorderCommand[] {
  if (platform === "darwin") {
    return [
      {
        command: "ffmpeg",
        args: [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "avfoundation",
          "-i",
          ":0",
          "-ar",
          String(sampleRate),
          "-ac",
          "1",
          "-t",
          String(maxSeconds),
          file,
        ],
      },
      {
        command: "rec",
        args: ["-q", "-r", String(sampleRate), "-c", "1", "-t", "wav", file],
      },
    ];
  }
  if (platform === "win32") {
    return [
      {
        command: "ffmpeg",
        args: [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "dshow",
          "-i",
          "audio=default",
          "-ar",
          String(sampleRate),
          "-ac",
          "1",
          "-t",
          String(maxSeconds),
          file,
        ],
      },
    ];
  }
  return [
    {
      command: "arecord",
      args: [
        "-q",
        "-f",
        "S16_LE",
        "-r",
        String(sampleRate),
        "-c",
        "1",
        "-d",
        String(maxSeconds),
        file,
      ],
    },
    {
      command: "parec",
      args: [
        "--format=s16le",
        `--rate=${sampleRate}`,
        "--channels=1",
        "--file-format=wav",
        file,
      ],
    },
    {
      command: "pw-record",
      args: ["--format=s16", `--rate=${sampleRate}`, "--channels=1", file],
    },
    {
      command: "ffmpeg",
      args: [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "alsa",
        "-i",
        "default",
        "-ar",
        String(sampleRate),
        "-ac",
        "1",
        "-t",
        String(maxSeconds),
        file,
      ],
    },
  ];
}

interface StartedProcess {
  child: ChildProcess;
  done: Promise<void>;
  stderr: () => string;
}

function launch(command: RecorderCommand, startupCheckMs: number): Promise<StartedProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, command.args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 2_000) stderr += chunk.toString("utf8");
    });
    let settled = false;
    let exited = false;
    let resolveDone!: () => void;
    let rejectDone!: (err: Error) => void;
    const done = new Promise<void>((res, rej) => {
      resolveDone = res;
      rejectDone = rej;
    });
    // Prevent an unhandled rejection if the process dies before stop().
    done.catch(() => {});

    // Give a missing device / bad flags a moment to fail so we can try the
    // next candidate, while a healthy recorder keeps running past the check.
    const timer = setTimeout(() => {
      if (settled || exited) return;
      settled = true;
      resolve({ child, done, stderr: () => stderr });
    }, Math.max(0, startupCheckMs));

    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    child.once("error", (err) => {
      exited = true;
      fail(new Error(`${command.command}: ${err.message}`));
      rejectDone(err);
    });
    child.once("close", (code, signal) => {
      exited = true;
      const detail = stderr.trim();
      if (code === 0) {
        resolveDone();
        // Exiting cleanly before the startup check means no recording began;
        // reject so launchFirst can fall back to the next candidate.
        fail(new Error(`${command.command} exited before recording started`));
      } else {
        const reason = signal ? `signal ${signal}` : `exit ${code ?? -1}`;
        const err = new Error(`${command.command} failed (${reason})${detail ? `: ${detail}` : ""}`);
        rejectDone(err);
        fail(err);
      }
    });
  });
}

async function launchFirst(
  candidates: RecorderCommand[],
  startupCheckMs: number,
): Promise<StartedProcess> {
  let lastError: Error | null = null;
  for (const candidate of candidates) {
    try {
      return await launch(candidate, startupCheckMs);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError ?? new Error("no microphone recorder available (install arecord, parec, pw-record, or ffmpeg)");
}

/** One microphone clip. Create a new recorder per recording. */
export class MicRecorder {
  readonly maxSeconds: number;
  private readonly filePath?: string;
  private readonly command?: RecorderCommand;
  private readonly sampleRate: number;
  private readonly startupCheckMs: number;
  private process: StartedProcess | null = null;
  private tempDir: string | null = null;
  private file: string | null = null;
  private state: "idle" | "recording" | "stopped" | "cancelled" = "idle";

  constructor(opts: MicRecorderOptions = {}) {
    this.maxSeconds = Math.max(1, Math.min(opts.maxSeconds ?? 15, MAX_STT_SECONDS));
    this.filePath = opts.filePath;
    this.command = opts.command;
    this.sampleRate = opts.sampleRate ?? 16000;
    this.startupCheckMs = opts.startupCheckMs ?? 120;
  }

  get recording(): boolean {
    return this.state === "recording";
  }

  /** Start capturing audio. Resolves once a recorder process is running. */
  async start(): Promise<void> {
    if (this.state !== "idle") throw new Error("recorder already used");
    if (this.filePath) {
      this.file = this.filePath;
    } else {
      this.tempDir = await mkdtemp(join(tmpdir(), "lyceum-mic-"));
      this.file = join(this.tempDir, "clip.wav");
    }
    const candidates = this.command
      ? [this.command]
      : recorderCandidates(this.file, this.maxSeconds, process.platform, this.sampleRate);
    try {
      this.process = await launchFirst(candidates, this.startupCheckMs);
      this.state = "recording";
    } catch (err) {
      await this.cleanupTemp();
      this.state = "cancelled";
      throw err;
    }
  }

  /** Finish recording (SIGINT lets the recorder finalize the WAV) and return the clip. */
  async stop(): Promise<RecordedAudio> {
    if (this.state !== "recording" || !this.process || !this.file) {
      throw new Error("recorder is not recording");
    }
    const proc = this.process;
    this.state = "stopped";
    try {
      if (proc.child.exitCode === null) proc.child.kill("SIGINT");
      await proc.done;
    } catch (err) {
      // A recorder that was killed at the max duration may exit non-zero
      // after writing a valid file; only fail when there is no audio.
      try {
        const audio = await readFile(this.file);
        if (!audio.byteLength) throw err;
        await this.cleanupTemp();
        return { audio, mimeType: "audio/wav", filename: "clip.wav" };
      } catch {
        await this.cleanupTemp();
        throw err;
      }
    }
    const audio = await readFile(this.file);
    await this.cleanupTemp();
    if (!audio.byteLength) throw new Error("recorder produced an empty audio file");
    return { audio, mimeType: "audio/wav", filename: "clip.wav" };
  }

  /** Abort recording without reading the clip and clean up. */
  async cancel(): Promise<void> {
    if (this.state === "cancelled") return;
    const proc = this.process;
    this.state = "cancelled";
    if (proc && proc.child.exitCode === null) {
      proc.child.kill("SIGINT");
      await proc.done.catch(() => {});
    }
    await this.cleanupTemp();
  }

  private async cleanupTemp(): Promise<void> {
    if (this.tempDir) {
      await rm(this.tempDir, { recursive: true, force: true }).catch(() => {});
      this.tempDir = null;
    }
  }
}

/** Convenience: record for `seconds` (default 8, capped at 30) and return the clip. */
export async function recordAudio(
  seconds = 8,
  opts: Omit<MicRecorderOptions, "maxSeconds"> = {},
): Promise<RecordedAudio> {
  const duration = Math.max(1, Math.min(seconds, MAX_STT_SECONDS));
  const recorder = new MicRecorder({ ...opts, maxSeconds: duration });
  await recorder.start();
  await new Promise((resolve) => setTimeout(resolve, duration * 1000));
  return recorder.stop();
}
