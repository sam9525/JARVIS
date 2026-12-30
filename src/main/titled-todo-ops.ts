import { cleanText } from "../shared/task-text";
import type { TodoOp, TodoOpResult } from "../shared/types";
import { parseLine, type createTodoStore } from "./todos";

/** `apply` runs a panel op. An add saved without a title gets one written into
 * its line once `suggest` answers; the add does not wait for it. `rewritten`
 * records a line the app changed elsewhere, so an op naming the old line still
 * applies. */
export function createTitledTodoOps(deps: {
  store: Pick<ReturnType<typeof createTodoStore>, "apply" | "giveTitle">;
  suggest(text: string): Promise<string | null>;
  onTitled(): void;
}): {
  apply(op: TodoOp): Promise<TodoOpResult>;
  rewritten(row: { line: number; raw: string; newRaw: string }): void;
} {
  // The panel can send an op that names a line as it was before the app
  // changed it, so every such change is kept.
  const appRows = new Map<string, string>();
  const keyOf = (line: number, raw: string): string => `${line}\n${raw}`;

  // A line rewritten back to an earlier text makes a cycle.
  const latest = (line: number, raw: string): string => {
    const seen = new Set([raw]);
    let next = appRows.get(keyOf(line, raw));
    while (next !== undefined && !seen.has(next)) {
      raw = next;
      seen.add(raw);
      next = appRows.get(keyOf(line, raw));
    }
    return raw;
  };

  const replayed = (op: TodoOp): TodoOp | null => {
    if (op.kind === "add") return null;
    const raw = latest(op.line, op.raw);
    const toRaw = op.kind === "move" ? latest(op.toLine, op.toRaw) : undefined;
    if (raw === op.raw && (op.kind !== "move" || toRaw === op.toRaw))
      return null;
    if (op.kind === "move") return { ...op, raw, toRaw: toRaw ?? op.toRaw };
    if (op.kind !== "edit") return { ...op, raw };
    // an untouched text box must not put back the text the app replaced
    const opened = parseLine(op.raw, op.line)?.text;
    const untouched =
      opened !== undefined && cleanText(op.text) === cleanText(opened);
    const text = untouched ? parseLine(raw, op.line)?.text : undefined;
    return { ...op, raw, text: text ?? op.text };
  };

  const title = async (text: string, project: string | null): Promise<void> => {
    const suggested = await deps.suggest(text);
    if (!suggested) return;
    const given = await deps.store.giveTitle({
      text,
      project,
      title: suggested,
    });
    if (!given) return;
    appRows.set(keyOf(given.line, given.raw), given.titledRaw);
    deps.onTitled();
  };

  return {
    async apply(op) {
      const result = await deps.store.apply(op);
      if (!result.ok) {
        const replay = result.error === "stale" ? replayed(op) : null;
        return replay ? deps.store.apply(replay) : result;
      }
      if (op.kind === "add" && !cleanText(op.title ?? ""))
        void title(op.text, op.project).catch(console.error);
      return result;
    },
    rewritten({ line, raw, newRaw }) {
      appRows.set(keyOf(line, raw), newRaw);
    },
  };
}
