import { expect, test } from "bun:test";
import { modules } from "../src/lib/course";
import { chatEvents } from "../src/lib/voice-events";

test("Hinglish chat reserves the capped response for visible tutor text", async () => {
  const fetchBefore = globalThis.fetch;
  const keyBefore = process.env.SARVAM_API_KEY;
  process.env.SARVAM_API_KEY = "mock";
  try {
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        model: "sarvam-105b", reasoning_effort: "none", max_tokens: 512, stream: true,
      });
      return new Response([
        'data: {"choices":[{"delta":{"reasoning_content":"hidden"}}]}',
        'data: {"choices":[{"delta":{"content":"What did you try?"},"finish_reason":"stop"}]}',
        'data: [DONE]',
      ].join("\n\n") + "\n\n");
    }) as typeof fetch;
    const events = [];
    for await (const event of chatEvents({
      moduleId: modules[0].id, language: "Hinglish", text: "Why does my Express route fail?",
    })) events.push(event);
    expect(events).toEqual([{ type: "text", text: "What did you try?" }, { type: "done" }]);
  } finally {
    globalThis.fetch = fetchBefore;
    if (keyBefore === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = keyBefore;
  }
});
