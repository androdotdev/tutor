// Session voice input: Ctrl+R / `/mic` starts the recorder, stops and
// transcribes via Saaras, then sends the transcript as the next coach turn.
import { describe, expect, test } from "bun:test";
import type { TUI } from "@earendil-works/pi-tui";
import type { ModuleDesc } from "@tutor/shared";
import type { RecordedAudio, TranscriptionOptions } from "@tutor/voice";
import type { TutorSession } from "@tutor/agents";
import { SessionView, type SessionVoiceInput } from "../src/tui/App";

const tui = { requestRender() {} } as unknown as TUI;

const module = {
  id: "m1",
  title: "One",
  dir: "one",
  moduleDir: "one",
  layout: "exercise",
} as ModuleDesc;

const clip: RecordedAudio = {
  audio: new Uint8Array([1, 2, 3]),
  mimeType: "audio/wav",
  filename: "clip.wav",
};

class FakeRecorder implements SessionVoiceInput {
  recording = false;
  starts = 0;
  stops = 0;
  cancels = 0;
  async start(): Promise<void> {
    this.starts += 1;
    this.recording = true;
  }
  async stop(): Promise<RecordedAudio> {
    this.stops += 1;
    this.recording = false;
    return clip;
  }
  async cancel(): Promise<void> {
    this.cancels += 1;
    this.recording = false;
  }
}

function makeSession(onAsk: (text: string) => Promise<string>): TutorSession {
  return {
    historyTurns: [],
    subscribe: () => () => {},
    abort() {},
    ask: onAsk,
  } as unknown as TutorSession;
}

async function tick(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("SessionView voice input", () => {
  test("Ctrl+R starts, stops, transcribes and sends the transcript", async () => {
    const recorder = new FakeRecorder();
    const asked: string[] = [];
    const transcribeCalls: TranscriptionOptions[] = [];
    const askedDone = Promise.withResolvers<void>();
    const view = new SessionView(tui, {
      session: makeSession(async (text) => {
        asked.push(text);
        askedDone.resolve();
        return "answer";
      }),
      module,
      onBack() {},
      onRewind() {},
      transcribeOptions: { apiKey: "k", model: "saaras:v4" },
      createRecorder: () => recorder,
      transcribe: async (audio, opts) => {
        expect(Array.from(audio)).toEqual([1, 2, 3]);
        transcribeCalls.push(opts);
        return { transcript: "what is a closure?" };
      },
    });

    expect(view.toggleVoiceInput()).toBe(true);
    await tick();
    expect(recorder.starts).toBe(1);
    expect(view.render(80).join("\n")).toContain("recording");

    expect(view.toggleVoiceInput()).toBe(true);
    await askedDone.promise;
    await tick();

    expect(recorder.stops).toBe(1);
    expect(transcribeCalls[0]).toMatchObject({
      apiKey: "k",
      model: "saaras:v4",
      filename: "clip.wav",
      mimeType: "audio/wav",
    });
    expect(asked).toEqual(["what is a closure?"]);
    const rows = view.transcript.render(80).join("\n");
    expect(rows).toContain("you » what is a closure?");
  });

  test("`/mic` toggles capture; Enter while recording stops and sends", async () => {
    const recorder = new FakeRecorder();
    let asked = "";
    const view = new SessionView(tui, {
      session: makeSession(async (text) => {
        asked = text;
        return "ok";
      }),
      module,
      onBack() {},
      onRewind() {},
      createRecorder: () => recorder,
      transcribe: async () => ({ transcript: "hello coach" }),
    });

    view.focusable.onSubmit?.("/mic");
    await tick();
    expect(recorder.starts).toBe(1);
    expect(recorder.recording).toBe(true);

    // Enter while recording stops it (even with an empty input line).
    view.focusable.onSubmit?.("");
    await tick();
    await tick();
    expect(recorder.stops).toBe(1);
    expect(asked).toBe("hello coach");
  });

  test("Esc cancels an active recording without calling the coach", async () => {
    const recorder = new FakeRecorder();
    let asked = false;
    const view = new SessionView(tui, {
      session: makeSession(async () => {
        asked = true;
        return "ok";
      }),
      module,
      onBack() {},
      onRewind() {},
      createRecorder: () => recorder,
      transcribe: async () => ({ transcript: "should not run" }),
    });

    view.toggleVoiceInput();
    await tick();
    view.focusable.onEscape?.();
    await tick();
    expect(recorder.cancels).toBe(1);
    expect(recorder.recording).toBe(false);
    expect(asked).toBe(false);
    expect(view.transcript.render(80).join("\n")).toContain("recording cancelled");
  });

  test("transcription failures surface a transcript note", async () => {
    const recorder = new FakeRecorder();
    const view = new SessionView(tui, {
      session: makeSession(async () => "ok"),
      module,
      onBack() {},
      onRewind() {},
      createRecorder: () => recorder,
      transcribe: async () => {
        throw new Error("Sarvam STT HTTP 401: bad key");
      },
    });
    view.toggleVoiceInput();
    await tick();
    view.toggleVoiceInput();
    await tick();
    await tick();
    expect(view.transcript.render(80).join("\n")).toContain("voice input error");
    expect(view.transcript.render(80).join("\n")).toContain("HTTP 401");
  });
});
