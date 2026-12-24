import { normalizeTaskText } from "../../shared/task-text";
import { projectKey, type Todo, type TodoChart } from "../../shared/types";

/** The line's own title, else the one the saved chart gave the same task. */
export function taskTitle(todo: Todo, chart: TodoChart): string | null {
  if (todo.title) return todo.title;
  if (!todo.project) return null;
  const wanted = normalizeTaskText(todo.text);
  const tasks = chart[projectKey(todo.project).toLowerCase()]?.tasks ?? [];
  return tasks.find((t) => normalizeTaskText(t.text) === wanted)?.title || null;
}
