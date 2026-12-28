import { modules } from "../../../lib/course";
import { json } from "../../../lib/http";
import { getOrCreateSessionId, sessionCookieHeader } from "../../../lib/limits";

export const runtime = "nodejs";

export function GET(req: Request) {
  const sid = getOrCreateSessionId(req);
  return json(modules.map(({ id, title }) => ({ id, title })), sessionCookieHeader(req, sid.id));
}
