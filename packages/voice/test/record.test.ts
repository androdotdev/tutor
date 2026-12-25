// Microphone recorder: candidate selection and process lifecycle (tested with
// an injected fake recorder so no audio device is touched).
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MicRecorder, recorderCandidates } from "../src/record";
import { MAX_STT_SECONDS } from "../src/transcribe";

describe("recorderCandidates", () => {
  test("Linux prefers arecord and caps duration with -d", () => {
    const candidates = recorderCandidates("/tmp/clip.wav", 12, "linux", 16000);
    expect(candidates[0].command).toBe("arecord");
    expect(candidates[0].args).toContain("-d");
    expect(candidates[0].args[candidates[0].args.indexOf("-d") + 1]).toBe("12");
    expect(candidates[0].args).toContain("/tmp/clip.wav");
    expect(candidates.some((c) => c.command === "ffmpeg")).toBe(true);
  });

  test("macOS uses ffmpeg avfoundation or rec", () => {
    const candidates = recorderCandidates("/tmp/clip.wav", 8, "darwin", 16000);
    expect(candidates[0].command).toBe("ffmpeg");
    expect(candidates[0].args).toContain("avfoundation");
    expect(candidates.some((c) => c.command === "rec")).toBe(true);
  });

  test("Windows uses ffmpeg dshow", () => {
    const candidates = recorderCandidates("/tmp/clip.wav", 8, "win32", 16000);
    expect(candidates[0].command).toBe("ffmpeg");
    expect(candidates[0].args).toContain("dshow");
  });
});

describe("MicRecorder lifecycle", () => {
  const script = [
    'require("node:fs").writeFileSync(process.argv[1], "RIFF-test");',
    'process.on("SIGINT", () => process.exit(0));',
    "setInterval(() => {}, 1000);",
  ].join(" ");

  test("start -> stop returns the recorded WAV and kills the recorder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lyceum-rec-"));
    const filePath = join(dir, "clip.wav");
    try {
      const rec = new MicRecorder({
        filePath,
        command: { command: process.execPath, args: ["-e", script, filePath] },
        startupCheckMs: 50,
      });
      await rec.start();
      expect(rec.recording).toBe(true);
      const clip = await rec.stop();
      expect(rec.recording).toBe(false);
      expect(clip.audio.toString()).toBe("RIFF-test");
      expect(clip.mimeType).toBe("audio/wav");
      expect(readFileSync(filePath).toString()).toBe("RIFF-test");
      await expect(rec.stop()).rejects.toThrow("not recording");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("cancel aborts and cleans up without throwing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lyceum-rec-"));
    const filePath = join(dir, "clip.wav");
    try {
      const rec = new MicRecorder({
        filePath,
        command: { command: process.execPath, args: ["-e", script, filePath] },
        startupCheckMs: 50,
      });
      await rec.start();
      await rec.cancel();
      expect(rec.recording).toBe(false);
      await expect(rec.stop()).rejects.toThrow("not recording");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("recorder that exits cleanly before starting rejects", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lyceum-rec-"));
    const filePath = join(dir, "clip.wav");
    try {
      const rec = new MicRecorder({
        filePath,
        command: { command: process.execPath, args: ["-e", "process.exit(0)", filePath] },
        startupCheckMs: 500,
      });
      await expect(rec.start()).rejects.toThrow("exited before recording started");
      expect(rec.recording).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("missing recorder binary rejects start", async () => {
    const rec = new MicRecorder({
      filePath: "/tmp/lyceum-does-not-matter.wav",
      command: { command: "definitely-not-a-recorder-binary", args: [] },
      startupCheckMs: 50,
    });
    await expect(rec.start()).rejects.toThrow("definitely-not-a-recorder-binary");
    expect(rec.recording).toBe(false);
  });

  test("maxSeconds is clamped to the REST API limit", () => {
    expect(new MicRecorder({ maxSeconds: 120 }).maxSeconds).toBe(MAX_STT_SECONDS);
    expect(new MicRecorder({ maxSeconds: 0 }).maxSeconds).toBe(1);
  });
});
