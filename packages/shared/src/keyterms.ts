/** Bias speech recognition using inline code and title words, never entire code fences. */
export function lessonKeyterms(markdown: string, title: string, limit = 20): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const clean = raw.trim().replace(/[.,;:!?'"()]+$/g, "").replace(/\(\)$/, "").trim();
    if (clean.length < 2 || clean.length > 32) return;
    if (/^\d+$/.test(clean) || /\s{2,}/.test(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  const withoutFences = markdown.replace(/(?:```|~~~)[\s\S]*?(?:```|~~~)/g, " ");
  for (const match of withoutFences.matchAll(/`([^`\n]+)`/g)) {
    const token = match[1].trim();
    // Skip multi-word commands/sentences longer than a short term.
    if (token.split(/\s+/).length <= 2) add(token);
    if (terms.length >= limit) return terms;
  }
  for (const word of title.split(/[^A-Za-z0-9_./-]+/)) {
    if (word.length >= 3) add(word);
    if (terms.length >= limit) break;
  }
  return terms;
}
