import { describe, expect, test } from "bun:test";
import { readNdjson } from "../src/api";

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

describe("readNdjson", () => {
  test("parses lines split across chunks, ignores blanks/bad lines, and flushes tail", async () => {
    const out: unknown[] = [];
    const stream = streamOf([
      '{"type":"text","text":"hel',
      'lo"}\n\nnot-json\n',
      '{"type":"audio","url":"/api/audio/01/a.wav"}\n{"type":"done"}',
    ]);
    for await (const event of readNdjson<{ type: string }>(stream)) out.push(event);
    expect(out).toEqual([
      { type: "text", text: "hello" },
      { type: "audio", url: "/api/audio/01/a.wav" },
      { type: "done" },
    ]);
  });

  test("decodes multibyte characters split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"text":"नमस्ते"}\n');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 11));
        controller.enqueue(bytes.slice(11));
        controller.close();
      },
    });
    const events: { text: string }[] = [];
    for await (const event of readNdjson<{ text: string }>(stream)) events.push(event);
    expect(events).toEqual([{ text: "नमस्ते" }]);
  });
});
