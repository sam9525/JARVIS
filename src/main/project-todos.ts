import { projectKey, type Todo } from "../shared/types";

export function projectOpenTodos(project: string, todos: Todo[]): Todo[] {
  const key = projectKey(project).toLowerCase();
  return todos.filter(
    (todo) =>
      !todo.done &&
      todo.project !== null &&
      projectKey(todo.project).toLowerCase() === key,
  );
}
