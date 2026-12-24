import { cleanText } from "../shared/task-text";
import type { TodoOp, TodoOpResult } from "../shared/types";
import type { createTodoStore } from "./todos";

/** Applies a panel op. An add saved without a title gets one written into its
 * line once `suggest` answers; the add does not wait for it. */
export function createTitledTodoOps(deps: {
  store: Pick<ReturnType<typeof createTodoStore>, "apply" | "giveTitle">;
  suggest(text: string): Promise<string | null>;
  onTitled(): void;
}): (op: TodoOp) => Promise<TodoOpResult> {
  // The panel can send an op before it redraws the titled line, so that op
  // still names the untitled one.
  const titledRows = new Map<string, string>();
  const keyOf = (line: number, raw: string): string => `${line}\n${raw}`;

  const retitled = (op: TodoOp): TodoOp | null => {
    if (op.kind === "add") return null;
    const raw = titledRows.get(keyOf(op.line, op.raw));
    const toRaw =
      op.kind === "move"
        ? titledRows.get(keyOf(op.toLine, op.toRaw))
        : undefined;
    if (raw === undefined && toRaw === undefined) return null;
    if (op.kind !== "move") return { ...op, raw: raw ?? op.raw };
    return { ...op, raw: raw ?? op.raw, toRaw: toRaw ?? op.toRaw };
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
    titledRows.set(keyOf(given.line, given.raw), given.titledRaw);
    deps.onTitled();
  };

  return async (op) => {
    const result = await deps.store.apply(op);
    if (!result.ok) {
      const replay = result.error === "stale" ? retitled(op) : null;
      return replay ? deps.store.apply(replay) : result;
    }
    if (op.kind === "add" && !cleanText(op.title ?? ""))
      void title(op.text, op.project).catch(console.error);
    return result;
  };
}
