// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import TodoComposer, {
  type ComposeRequest,
} from "../../src/renderer/todos/TodoComposer";
import { parseTodos } from "../../src/main/todos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const [task] = parseTodos(
  "# Todo\n- [ ] Fix the ring snap @JARVIS 2026-09-27\n",
).todos;
const EDIT: ComposeRequest = { mode: "edit", todo: task, project: "JARVIS" };

const ok = () => vi.fn().mockResolvedValue({ ok: true });
const render = (request: ComposeRequest = { mode: "add" }, onOp = ok()) => {
  const onClose = vi.fn();
  act(() =>
    root.render(
      <TodoComposer
        request={request}
        projects={["JARVIS", "AeroGraph"]}
        colors={{ JARVIS: "#8b7cf6" }}
        onOp={onOp}
        onClose={onClose}
      />,
    ),
  );
  return { onOp, onClose };
};
const $ = (sel: string) => container.querySelector(sel) as HTMLElement;
const textBox = () => $("textarea") as HTMLTextAreaElement;
const titleBox = () => $('input[aria-label="Task title"]') as HTMLInputElement;
const chips = () =>
  [...container.querySelectorAll("button[aria-pressed]")] as HTMLElement[];
const chip = (label: string) => chips().find((b) => b.textContent === label)!;
const pressed = () => $('button[aria-pressed="true"]')?.textContent;
const button = (label: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  ) as HTMLElement;
const fill = (box: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(box),
    "value",
  )!.set!;
  act(() => {
    setter.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const type = (value: string) => fill(textBox(), value);
const typeTitle = (value: string) => fill(titleBox(), value);
const key = (k: string, isComposing = false, box: HTMLElement = textBox()) =>
  act(async () => {
    box.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, isComposing }),
    );
  });

describe("TodoComposer", () => {
  it("adds tasks with the chosen project and stays open for the next", async () => {
    const { onOp, onClose } = render();
    expect(chips().map((b) => b.textContent)).toEqual([
      "Personal",
      "JARVIS",
      "AeroGraph",
    ]);
    expect(pressed()).toBe("Personal");
    type("Buy milk");
    await key("Enter");
    expect(onOp).toHaveBeenLastCalledWith({
      kind: "add",
      title: null,
      text: "Buy milk",
      project: null,
    });
    expect(textBox().value).toBe("");
    type("Ship");
    act(() => chip("JARVIS").click());
    await act(async () => button("Add").click());
    expect(onOp).toHaveBeenLastCalledWith({
      kind: "add",
      title: null,
      text: "Ship",
      project: "JARVIS",
    });
    expect(pressed()).toBe("JARVIS");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("edits text and project, then closes; Esc closes without saving", async () => {
    const { onOp, onClose } = render(EDIT);
    expect(textBox().value).toBe("Fix the ring snap");
    expect(pressed()).toBe("JARVIS");
    expect(button("Save")).toBeTruthy();
    type("Fix the snap");
    act(() => chip("AeroGraph").click());
    await key("Enter");
    expect(onOp).toHaveBeenCalledWith({
      kind: "edit",
      line: 1,
      raw: "- [ ] Fix the ring snap @JARVIS 2026-09-27",
      text: "Fix the snap",
      project: "AeroGraph",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await key("Escape");
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onOp).toHaveBeenCalledTimes(1);
  });

  it("keeps a project token that names no workspace as its own chip", () => {
    render({ mode: "edit", todo: task, project: "OldName" });
    expect(pressed()).toBe("OldName");
  });

  it("turns a pasted newline into a space, since a task is one line", () => {
    render();
    type("Buy\n  milk");
    expect(textBox().value).toBe("Buy milk");
  });

  it("writes nothing for an empty add", async () => {
    const { onOp } = render();
    await key("Enter");
    expect(onOp).not.toHaveBeenCalled();
  });

  it("keeps the typed task and shows why when an add is refused", async () => {
    const onOp = vi.fn().mockResolvedValue({ ok: false, error: "EBUSY" });
    render({ mode: "add" }, onOp);
    type("Buy milk");
    await key("Enter");
    expect(textBox().value).toBe("Buy milk");
    expect($('[data-testid="todo-error"]').textContent).toBe(
      "Not saved: EBUSY",
    );
    onOp.mockResolvedValue({ ok: true });
    await key("Enter");
    expect($('[data-testid="todo-error"]')).toBeNull();
  });

  it("stays open when an edit is refused", async () => {
    const { onClose } = render(
      EDIT,
      vi.fn().mockResolvedValue({ ok: false, error: "stale" }),
    );
    await key("Enter");
    expect(onClose).not.toHaveBeenCalled();
    expect($('[data-testid="todo-error"]').textContent).toBe(
      "This task changed meanwhile. Copy your text, close this box and open the task again.",
    );
  });

  it("offers projects after @ and moves the pick into the project", async () => {
    const { onOp } = render();
    type("Fix the ring @");
    const offered = () =>
      [...container.querySelectorAll('[role="option"]')].map(
        (b) => b.textContent,
      );
    expect(offered()).toEqual(["@JARVIS", "@AeroGraph"]);
    type("Fix the ring @ja");
    expect(offered()).toEqual(["@JARVIS"]);
    await key("Enter");
    expect(textBox().value).toBe("Fix the ring");
    expect(pressed()).toBe("JARVIS");
    expect(offered()).toEqual([]);
    expect(onOp).not.toHaveBeenCalled();
  });

  it("ignores Enter while an IME is composing", async () => {
    const { onOp } = render(EDIT);
    await key("Enter", true);
    expect(onOp).not.toHaveBeenCalled();
  });
});

describe("TodoComposer title", () => {
  const [titled] = parseTodos(
    "- [ ] **Ring** Fix the ring snap @JARVIS\n",
  ).todos;
  const EDIT_TITLED: ComposeRequest = {
    mode: "edit",
    todo: titled,
    project: "JARVIS",
  };

  it("adds a title with the text, then clears both and focuses the title", async () => {
    const { onOp } = render();
    expect(document.activeElement).toBe(titleBox());
    expect(titleBox().maxLength).toBe(60);
    expect(titleBox().placeholder).toBe("Short title (optional)");
    typeTitle("Milk");
    type("Buy milk");
    textBox().focus();
    await key("Enter");
    expect(onOp).toHaveBeenLastCalledWith({
      kind: "add",
      title: "Milk",
      text: "Buy milk",
      project: null,
    });
    expect(titleBox().value).toBe("");
    expect(textBox().value).toBe("");
    expect(document.activeElement).toBe(titleBox());
  });

  it("adds without a title", async () => {
    const { onOp } = render();
    typeTitle("   ");
    type("Buy milk");
    await key("Enter");
    expect(onOp.mock.calls[0][0].title).toBeNull();
  });

  it("Enter in the title moves to the text and saves nothing", async () => {
    const { onOp } = render();
    typeTitle("Milk");
    type("Buy milk");
    await key("Enter", true, titleBox());
    expect(document.activeElement).toBe(titleBox());
    await key("Enter", false, titleBox());
    expect(document.activeElement).toBe(textBox());
    expect(onOp).not.toHaveBeenCalled();
  });

  it("Esc in the title closes", async () => {
    const { onClose } = render();
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    await key("Escape", false, titleBox());
    window.removeEventListener("keydown", outer);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it("an edit of the text sends no title", async () => {
    const { onOp } = render(EDIT_TITLED);
    expect(titleBox().value).toBe("Ring");
    expect(document.activeElement).toBe(textBox());
    type("Fix the snap");
    await key("Enter");
    expect(onOp.mock.calls[0][0]).not.toHaveProperty("title");
  });

  it("an edit that clears the title sends null", async () => {
    const { onOp } = render(EDIT_TITLED);
    typeTitle("");
    await key("Enter");
    expect(onOp.mock.calls[0][0].title).toBeNull();
  });

  it("shows the chart title as placeholder and does not save it", async () => {
    const onOp = ok();
    act(() =>
      root.render(
        <TodoComposer
          request={EDIT}
          chartTitle="Ring"
          projects={["JARVIS"]}
          colors={{}}
          onOp={onOp}
          onClose={vi.fn()}
        />,
      ),
    );
    expect(titleBox().value).toBe("");
    expect(titleBox().placeholder).toBe("Ring");
    await key("Enter");
    expect(onOp.mock.calls[0][0]).not.toHaveProperty("title");
  });

  it("keeps the draft when a title is refused", async () => {
    render(
      { mode: "add" },
      vi.fn().mockResolvedValue({ ok: false, error: "bad title" }),
    );
    typeTitle("A*B");
    type("Buy milk");
    await key("Enter");
    expect(titleBox().value).toBe("A*B");
    expect(textBox().value).toBe("Buy milk");
    expect($('[data-testid="todo-error"]').textContent).toBe(
      "Not saved: bad title",
    );
  });
});
