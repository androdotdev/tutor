export function clampTtsText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (maxChars <= 0 || trimmed.length <= maxChars) return trimmed;
  const slice = trimmed.slice(0, maxChars);
  const boundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf("। "),
  );
  if (boundary >= Math.floor(maxChars * 0.25)) return slice.slice(0, boundary + 1).trim();
  const ws = slice.lastIndexOf(" ");
  return (ws > 0 ? slice.slice(0, ws) : slice).trim();
}
