import { reserve, type Settle, type LimitKind } from "./limits";

export async function guard(req: Request, ...kinds: LimitKind[]): Promise<Response | Settle> {
  try {
    const settle = await reserve(req, kinds);
    if (settle) return settle;
    return new Response("Daily quota reached. Limits reset at midnight UTC. Notes and browser tests still work.", { status: 429 });
  } catch {
    return new Response("AI features are paused. You can still read notes and run browser tests.", { status: 503 });
  }
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "audio"; url: string }
  | { type: "voice-error"; message: string }
  | { type: "error"; message: string }
  | { type: "done" };

/** Turn an async event generator into an NDJSON streaming Response. */
export function ndjson(events: AsyncGenerator<StreamEvent>, settle: Settle): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      const delivered = new Set<LimitKind>();
      try {
        for await (const event of events) {
          if (event.type === "done") delivered.add("chat");
          if (event.type === "audio" && event.url) delivered.add("speak");
          out.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        }
      } catch (err) {
        out.enqueue(encoder.encode(JSON.stringify({ type: "error", message: (err as Error).message }) + "\n"));
      } finally {
        await settle(...delivered);
        out.close();
      }
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
