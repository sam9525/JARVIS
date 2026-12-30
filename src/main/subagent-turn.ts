const INTERRUPTED = "[Request interrupted by user";

function userText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) =>
      typeof (block as { text?: unknown } | null)?.text === "string"
        ? (block as { text: string }).text
        : "",
    )
    .join("");
}

export function turnEnded(text: string): boolean {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (typeof entry !== "object" || entry === null) continue;
    const rec = entry as {
      type?: unknown;
      isApiErrorMessage?: unknown;
      message?: { stop_reason?: unknown; content?: unknown };
    };
    if (rec.type === "assistant") {
      return (
        rec.message?.stop_reason === "end_turn" ||
        rec.isApiErrorMessage === true
      );
    }
    if (rec.type === "user") {
      return userText(rec.message?.content).startsWith(INTERRUPTED);
    }
  }
  return false;
}
