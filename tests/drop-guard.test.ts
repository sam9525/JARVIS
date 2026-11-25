// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { installDropGuard } from "../src/renderer/drop-guard";

type Transfer = { types: string[]; dropEffect?: string };

function fire(
  target: Document | Element,
  type: string,
  types: string[],
  dataTransfer: Transfer = { types },
): boolean {
  const event = new Event(type, { cancelable: true, bubbles: true });
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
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

  it("shows a no-drop cursor outside the drop zone only", () => {
    const remove = installDropGuard(document);
    const zone = document.createElement("div");
    zone.dataset.dropZone = "";
    const inside = document.createElement("span");
    zone.appendChild(inside);
    const outside = document.createElement("div");
    document.body.append(zone, outside);

    const away: Transfer = { types: ["Files"], dropEffect: "copy" };
    fire(outside, "dragover", ["Files"], away);
    expect(away.dropEffect).toBe("none");

    const near: Transfer = { types: ["Files"], dropEffect: "copy" };
    fire(inside, "dragover", ["Files"], near);
    expect(near.dropEffect).toBe("copy");

    zone.remove();
    outside.remove();
    remove();
  });
});
