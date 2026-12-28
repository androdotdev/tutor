import { readQuota } from "../../../lib/limits";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    return Response.json(await readQuota(req), { headers });
  } catch {
    return new Response("Usage unavailable", { status: 503, headers });
  }
}
