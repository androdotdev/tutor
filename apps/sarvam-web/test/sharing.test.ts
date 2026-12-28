import { test, expect } from "bun:test";
import { modules } from "../src/lib/course";
import { buildChatMessages } from "../src/lib/tutor";

test("a one-turn attachment is learner data and never part of the system prompt", () => {
  const attachment = "// PRIVATE_DRAFT";
  const turns = buildChatMessages(modules[0], [], "hint", undefined, attachment);
  expect(turns.filter(t => t.content.includes(attachment)).map(t => t.role)).toEqual(["user"]);
  expect(turns.at(-1)?.content).toBe("hint");
  const next = buildChatMessages(modules[0], [], "more");
  expect(JSON.stringify(next)).not.toContain(attachment);
});
