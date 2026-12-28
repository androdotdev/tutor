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
  Tanglish: {
    code: "ta-IN",
    mode: "codemix",
    reply: "Tanglish (natural Tamil mixed with English programming terms)",
  },
  Tamil: { code: "ta-IN", mode: "transcribe", reply: "Tamil" },
  Telugu: {
    code: "te-IN",
    mode: "codemix",
    reply: "natural Telugu mixed with English programming terms",
  },
  Bengali: {
    code: "bn-IN",
    mode: "codemix",
    reply: "natural Bengali mixed with English programming terms",
  },
  Marathi: {
    code: "mr-IN",
    mode: "codemix",
    reply: "natural Marathi mixed with English programming terms",
  },
  Kannada: {
    code: "kn-IN",
    mode: "codemix",
    reply: "natural Kannada mixed with English programming terms",
  },
} as const;

export type Language = keyof typeof languages;
export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}
