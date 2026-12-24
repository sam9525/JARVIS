import type { Todo, TodoChart } from "../../shared/types";
import { chartTask } from "./chart-task";

/** The line's own title, else the one the saved chart gave the same task. */
export function taskTitle(todo: Todo, chart: TodoChart): string | null {
  return todo.title || chartTask(todo, chart)?.title || null;
}
