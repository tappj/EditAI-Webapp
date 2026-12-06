export function chatClarificationLines(text: string) {
  const lines = text.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (
    (lines.length === 3 || lines.length === 4) &&
    /[?？؟]$/.test(lines[0]) &&
    lines.slice(1).every((line, index) =>
      line.startsWith(["A) ", "B) ", "C) "][index]) && line.length > 3,
    )
  ) return lines;
}

export function briefChatMessage(text: string) {
  const clarification = chatClarificationLines(text);
  if (clarification) return clarification.join("\n");

  const first =
    text
      .trim()
      .split(/[;；]|(?<=[.!?])\s+/)[0]
      ?.trimEnd() || "";
  const words = first.split(/\s+/);
  return words.length > 24 ? words.slice(0, 24).join(" ") + "…" : first;
}
