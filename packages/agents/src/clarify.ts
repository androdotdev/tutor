import { Agent } from "@earendil-works/pi-agent-core";
import { buildModel, buildStreamFn, type ProviderSelection } from "@tutor/llms";
import {
  createAskUserTool,
  defaultPromptLine,
  type AskUserFn,
  type AskUserQA,
} from "@tutor/core";
import { attachPiBridge, lastAssistantText, type TutorRuntimeEvent } from "./pi-events";
import { stageSink, wireAbort } from "./progress";

export interface ClarifyOptions {
  provider: ProviderSelection;
  prompt: string;
  askUser?: AskUserFn;
  /** Stream the model's reasoning/text and log tool calls to stdout. */
  progress?: boolean;
  /** Append the full stream to this file (lyceum new --log). */
  logFile?: string;
  /** Abort the in-flight clarify run (Esc in the TUI). */
  abort?: AbortSignal;
  /** Extra app-facing listener alongside the stage sink (TUI transcript). */
  onEvent?: (event: TutorRuntimeEvent) => void;
}

export interface ClarifyResult {
  recap: string;
  qa: AskUserQA[];
}

const MAX_CLARIFY_ITERATIONS = 10;

function buildClarifyPrompt(): string {
  return [
    "You are planning an interactive self-learning course from the task you are given.",
    "FIRST identify the SPECIFIC subject the learner named using your own knowledge. Named tools, languages, libraries, and products are often written without spacing or punctuation (for example \"effectts\" means the Effect TypeScript library — Effect-TS — not generic side effects). The original request is authoritative: never replace a named subject with a generic adjacent concept.",
    "Ask up to 3 clarifying questions ONE AT A TIME using the ask_user tool: learner level, scope, format (interactive exercises vs reading vs both), and any module-count preference. Ask about the learner's background or preferences — do not ask the learner to identify a subject they already named. If an answer is vague, terse, or contradicts the named subject, keep the named subject from the original request and infer sensible defaults.",
    "ALWAYS pass the question text in the ask_user \"question\" argument — never call it empty. After each answer you may ask another question or finish.",
    "When you have enough, reply with a single short recap paragraph naming the resolved subject explicitly (canonical library/tool/technology name and what it is), plus target level, scope, and planned module count. Stop calling tools once you recap.",
  ].join("\n");
}

/**
 * Combine the original request and clarify recap into the context passed to
 * research and planning. The original request stays authoritative so a vague
 * or mistaken answer to a clarifying question cannot change the subject.
 */
export function clarifiedContext(prompt: string, recap: string): string {
  return [
    `Original request (authoritative — preserve its exact subject, library, or technology): ${prompt}`,
    `Clarification (learner preferences; may be brief or vague — do not let it replace the original subject): ${recap}`,
  ].join("\n\n");
}

/** Runs the clarify stage: ask the human a few questions, then get a recap. */
export async function runClarify(opts: ClarifyOptions): Promise<ClarifyResult> {
  const { tool, getQA } = createAskUserTool(opts.askUser ?? defaultPromptLine());
  const agent = new Agent({
    streamFn: buildStreamFn(opts.provider),
    initialState: {
      systemPrompt: buildClarifyPrompt(),
      model: buildModel(opts.provider),
      thinkingLevel: "off",
      tools: [tool],
    },
  });
  const bridge = attachPiBridge(agent, {
    maxIterations: MAX_CLARIFY_ITERATIONS,
    onEvent: stageSink("clarify", {
      progress: opts.progress,
      logFile: opts.logFile,
      onEvent: opts.onEvent,
    }),
  });

  const unwire = wireAbort(agent, opts.abort);
  try {
    await agent.prompt(opts.prompt);
  } finally {
    unwire();
  }
  if (!bridge.capped()) {
    const error = agent.state.errorMessage;
    if (error) throw new Error(error ?? "clarify run failed");
  }
  const recap = lastAssistantText(agent);
  if (recap.trim() === "") {
    throw new Error("clarify produced no recap");
  }
  return { recap, qa: getQA() };
}
