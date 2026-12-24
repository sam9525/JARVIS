import { normalizeTaskText } from "../../shared/task-text";
import {
  projectKey,
  type ChartTask,
  type Todo,
  type TodoChart,
} from "../../shared/types";

/** The saved chart's entry for the same task in the same project. */
export function chartTask(todo: Todo, chart: TodoChart): ChartTask | undefined {
  if (!todo.project) return undefined;
  const wanted = normalizeTaskText(todo.text);
  const tasks = chart[projectKey(todo.project).toLowerCase()]?.tasks ?? [];
  return tasks.find((t) => normalizeTaskText(t.text) === wanted);
}
