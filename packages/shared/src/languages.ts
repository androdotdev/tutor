// The web picker uses one preference for dictation, tutor prose and playback.
// "Default" leaves the CLI's environment/config choices alone.
export const languages = {
  Hinglish: {
    code: "hi-IN",
    mode: "codemix",
    reply: "Hinglish (natural Hindi mixed with English programming terms)",
  },
  English: { code: "en-IN", mode: "transcribe", reply: "English" },
  Hindi: { code: "hi-IN", mode: "transcribe", reply: "Hindi" },
} as const;

export type Language = keyof typeof languages;
export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}
