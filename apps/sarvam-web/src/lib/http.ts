import { reserve, type LimitKind } from "./limits";

export async function guard(req: Request, ...kinds: LimitKind[]): Promise<Response | null> {
  try {
    if (await reserve(req, kinds)) return null;
    return new Response("Daily quota reached. Limits reset at midnight UTC. Notes and browser tests still work.", { status: 429 });
  } catch {
    return new Response("AI features are paused. You can still read notes and run browser tests.", { status: 503 });
  }
}

export function json(data: unknown, cookie?: string, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...(cookie ? { "set-cookie": cookie } : {}) },
  });
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "audio"; url: string }
  | { type: "voice-error"; message: string }
  | { type: "error"; message: string }
  | { type: "done" };

/** Turn an async event generator into an NDJSON streaming Response. */
export function ndjson(events: AsyncGenerator<StreamEvent>, cookie?: string): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      try {
        for await (const event of events) {
          out.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        }
      } catch (err) {
        out.enqueue(encoder.encode(JSON.stringify({ type: "error", message: (err as Error).message }) + "\n"));
      } finally {
        out.close();
      }
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      ...(cookie ? { "set-cookie": cookie } : {}),
    },
  });
}
