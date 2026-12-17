// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Composer from "../../src/renderer/session-screen/Composer";
import { getDraft, setDraft } from "../../src/renderer/session-screen/drafts";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "w1#drop";
let host: HTMLDivElement;
let root: Root;
let onError: ReturnType<typeof vi.fn<(msg: string | null) => void>>;
let ptyInput: ReturnType<typeof vi.fn>;
let savePastedImage: ReturnType<typeof vi.fn>;
let paths: Record<string, string>;

function file(name: string, type = ""): File {
  const f = new File(["x"], name, { type });
  (f as any).arrayBuffer = async () => new ArrayBuffer(1);
  return f;
}

function dragEvent(
  type: string,
  files: File[],
  types: string[] = ["Files"],
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { types, files } });
  return event;
}

function drag(
  target: Element,
  type: string,
  types: string[] = ["Files"],
): Event {
  const event = dragEvent(type, [], types);
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const overlay = () => host.textContent?.includes("Drop to attach") ?? false;

async function mount(): Promise<HTMLTextAreaElement> {
  await act(async () => {
    root.render(
      <Composer
        sessionKey={KEY}
        files={[]}
        currentModel=""
        onError={onError}
      />,
    );
  });
  return host.querySelector("textarea") as HTMLTextAreaElement;
}

async function drop(box: Element, files: File[]): Promise<void> {
  await act(async () => {
    box.dispatchEvent(dragEvent("drop", files));
  });
}

beforeEach(() => {
  setDraft(KEY, "");
  onError = vi.fn();
  ptyInput = vi.fn(async () => true);
  savePastedImage = vi.fn(async () => "C:/saved/pic.png");
  paths = {};
  (window as any).jarvis = {
    ptyInput,
    savePastedImage,
    listTranscripts: vi.fn(async () => []),
    listCommands: vi.fn(async () => []),
    pathForFile: (f: File) => paths[f.name] ?? "",
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("Composer file drop", () => {
  it("inserts the paths of dropped disk files at the caret", async () => {
    const box = await mount();
    paths = { "a.txt": "C:/a.txt", "b.txt": "C:/b.txt" };
    await drop(box, [file("a.txt"), file("b.txt")]);
    expect(getDraft(KEY)).toBe("C:/a.txt C:/b.txt ");
    expect(ptyInput).not.toHaveBeenCalled();
  });

  it("focuses the box with the caret after the inserted paths", async () => {
    const box = await mount();
    paths = { "a.txt": "C:/a.txt" };
    await drop(box, [file("a.txt")]);
    expect(document.activeElement).toBe(box);
    expect(box.selectionStart).toBe("C:/a.txt ".length);
  });

  it("names every skipped file in one message", async () => {
    const box = await mount();
    await drop(box, [file("a.zip"), file("b.zip")]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("could not attach a.zip, b.zip");
  });
  it("saves a path-less image and inserts the saved path", async () => {
    const box = await mount();
    await drop(box, [file("shot.png", "image/png")]);
    expect(savePastedImage).toHaveBeenCalledTimes(1);
    expect(savePastedImage.mock.calls[0][1]).toBe("png");
    expect(getDraft(KEY)).toBe("C:/saved/pic.png ");
  });

  it("skips a path-less non-image, names it, and keeps the others", async () => {
    const box = await mount();
    paths = { "a.txt": "C:/a.txt" };
    await drop(box, [file("a.txt"), file("x.zip", "application/zip")]);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("x.zip"));
    expect(getDraft(KEY)).toBe("C:/a.txt ");
  });

  it("inserts into the latest draft when it changed during a save", async () => {
    const box = await mount();
    let release: (p: string) => void = () => undefined;
    savePastedImage.mockImplementation(
      () => new Promise<string>((r) => (release = r)),
    );
    box.dispatchEvent(dragEvent("drop", [file("shot.png", "image/png")]));
    await act(async () => {
      await vi.waitFor(() => expect(savePastedImage).toHaveBeenCalled());
      setDraft(KEY, "hello world");
      release("C:/saved/pic.png");
    });
    expect(getDraft(KEY)).toContain("C:/saved/pic.png ");
    expect(getDraft(KEY)).toContain("hello world");
  });

  it("shows the overlay for a file drag and keeps it across child events", async () => {
    const box = await mount();
    const zone = box.closest("[data-drop-zone]") as Element;
    drag(zone, "dragenter");
    expect(overlay()).toBe(true);
    drag(box, "dragenter");
    drag(box, "dragleave");
    expect(overlay()).toBe(true);
    drag(zone, "dragleave");
    expect(overlay()).toBe(false);
  });

  it("hides the overlay on drop", async () => {
    const box = await mount();
    drag(box, "dragenter");
    expect(overlay()).toBe(true);
    await drop(box, []);
    expect(overlay()).toBe(false);
  });

  it("ignores a text drag", async () => {
    const box = await mount();
    const event = drag(box, "dragenter", ["text/plain"]);
    expect(overlay()).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });
});
