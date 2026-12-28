// Dependencies Vite leaves external, so the packager must copy them whole.
const KEEP_DEPS = ["/node_modules/node-pty"];

// The installed app hides voice, so its models would only add about 780 MB.
// Vite copies them from public/ into the built renderer, inside `/.vite`.
const VOICE_ASSETS = /^\/\.vite\/renderer\/[^/]+\/voice(?:\/|$)/;

// Left unset, the Vite plugin ignores everything outside `.vite`, which
// drops node-pty — the one dependency Vite leaves external and so the one
// that must ship as a real package. An ancestor of a kept path stays
// walkable, or the copy never descends far enough to reach it.
export function packagerIgnore(file: string): boolean {
  if (!file) return false;
  if (VOICE_ASSETS.test(file)) return true;
  if (file.startsWith("/.vite")) return false;
  if (file.endsWith(".pdb")) return true; // 53 MB of debug symbols
  return !KEEP_DEPS.some(
    (d) => file === d || file.startsWith(`${d}/`) || d.startsWith(`${file}/`),
  );
}
