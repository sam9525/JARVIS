export function dropInsertion(paths: string[]): string {
  return paths
    .filter((path) => path !== "")
    .map((path) => (/\s/.test(path) ? `"${path}"` : path))
    .map((path) => `${path} `)
    .join("");
}
