// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { installDropGuard } from "../src/renderer/drop-guard";

function fire(target: Document, type: string, types: string[]): boolean {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { types } });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("installDropGuard", () => {
  it("prevents a file drop and dragover", () => {
    const remove = installDropGuard(document);
    expect(fire(document, "drop", ["Files"])).toBe(true);
    expect(fire(document, "dragover", ["Files"])).toBe(true);
    remove();
  });

  it("leaves a non-file drop alone", () => {
    const remove = installDropGuard(document);
    expect(fire(document, "drop", ["text/plain"])).toBe(false);
    remove();
  });

  it("detaches both listeners", () => {
    const remove = installDropGuard(document);
    remove();
    expect(fire(document, "drop", ["Files"])).toBe(false);
    expect(fire(document, "dragover", ["Files"])).toBe(false);
  });
});
