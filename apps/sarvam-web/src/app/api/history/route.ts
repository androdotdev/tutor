import { json } from "../../../lib/http";
import { getOrCreateSessionId, sessionCookieHeader } from "../../../lib/limits";

/** Conversation history lives in the learner's browser; this endpoint mints the session cookie. */
export function GET(req: Request) {
  const sid = getOrCreateSessionId(req);
  return json({ sid: sid.id }, sessionCookieHeader(req, sid.id));
}
