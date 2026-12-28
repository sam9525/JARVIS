import { describe, it, expect } from "vitest";
import { packagerIgnore } from "../../scripts/packager-ignore";

describe("packagerIgnore", () => {
  const page = "/.vite/renderer/main_window";

  it.each([
    `${page}/voice`,
    `${page}/voice/models/whisper-large-v3-turbo/config.json`,
    `${page}/voice/wasm/ort-wasm-simd-threaded.jsep.wasm`,
    `${page}/voice/face_landmarker.task`,
    "/src/main/index.ts",
    "/node_modules/react/index.js",
    "/node_modules/node-pty/prebuilds/win32-x64/pty.pdb",
  ])("leaves out %s", (file) => expect(packagerIgnore(file)).toBe(true));

  it.each([
    "",
    "/.vite",
    "/.vite/build/index.js",
    `${page}/index.html`,
    `${page}/assets/voice-tracker-abc.js`,
    `${page}/hands/hand_landmarker.task`,
    "/node_modules",
    "/node_modules/node-pty",
    "/node_modules/node-pty/lib/index.js",
  ])("keeps %s", (file) => expect(packagerIgnore(file)).toBe(false));
});
