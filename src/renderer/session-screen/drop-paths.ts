export function dropInsertion(paths: string[]): string {
  return paths
    .map((path) => (path.includes(" ") ? `"${path}"` : path))
    .map((path) => `${path} `)
    .join("");
}
