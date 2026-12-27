// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-empty-function */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    loadAddon() {}
    open() {}
    focus() {}
    onData() {}
    writeln() {}
    write() {}
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));

import TerminalPanel from "../../src/renderer/terminal/TerminalPanel";
import type {
  MessageBoxSize,
  Workspace,
  WorkspaceStatus,
} from "../../src/shared/types";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const workspace: Workspace = {
  id: "w1",
  name: "vault",
  rootPath: "D:\\vault",
  kind: "vault",
  sourceId: "vault",
};

const inbox: { workspaces: Workspace[]; statuses: WorkspaceStatus[] } = {
  workspaces: [workspace],
  statuses: [
    {
      workspaceId: "w1",
      kind: "idle",
      call: "",
      message: "all done",
      since: 0,
      reads: 2,
      edits: 1,
      sessions: [],
    },
  ],
};

describe("TerminalPanel inbox detail height", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onMessageBoxResize: ReturnType<typeof vi.fn<(s: MessageBoxSize) => void>>;

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(window, "innerWidth", {
      value: 1600,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 500,
      configurable: true,
    });
    (window as unknown as { jarvis: Record<string, unknown> }).jarvis = {
      staleReindexCommand: vi.fn(async () => null),
      ptyResize: vi.fn(),
      ptyInput: vi.fn(async () => true),
      onPtyData: vi.fn(),
      onPtyExit: vi.fn(),
      draftState: vi.fn(),
      onTranscript: vi.fn(),
      onStatusLine: vi.fn(),
      getTranscript: vi.fn(async () => []),
      getStatusLine: vi.fn(async () => null),
      dismissInbox: vi.fn(),
    };
    HTMLElement.prototype.setPointerCapture = vi.fn();
    onMessageBoxResize = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const must = <T,>(el: T | null): T => {
    if (!el) throw new Error("expected element");
    return el;
  };

  const openDetail = async (
    messageBoxSize: MessageBoxSize,
    offsetHeight: number,
  ) => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(340);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
      offsetHeight,
    );
    await act(async () => {
      root.render(
        <TerminalPanel
          workspace={workspace}
          sessionKey={workspace.id}
          inbox={inbox}
          messageBoxSize={messageBoxSize}
          onMessageBoxResize={onMessageBoxResize}
        />,
      );
    });
    await act(async () => {
      must(
        container.querySelector<HTMLElement>('[data-testid="inbox-row-w1"]'),
      ).click();
    });
  };

  it("uses the stored height as a maximum only", async () => {
    await openDetail({ width: 340, height: 906 }, 120);
    const box = must(
      container.querySelector<HTMLElement>('[data-testid="inbox-detail"]'),
    );
    expect(box.style.height).toBe("");
    // 500 tall window, top at the 20px gap, 20px left below
    expect(box.style.maxHeight).toBe("460px");
  });

  it("a stored height below the window's room is the maximum", async () => {
    await openDetail({ width: 340, height: 300 }, 120);
    const box = must(
      container.querySelector<HTMLElement>('[data-testid="inbox-detail"]'),
    );
    expect(box.style.maxHeight).toBe("300px");
  });

  it("a width key press saves the stored maximum, not the window's", async () => {
    await openDetail({ width: 340, height: 906 }, 120);
    const grip = must(
      container.querySelector('[aria-label="Resize message box"]'),
    );
    act(() => {
      grip.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    // jsdom puts the panel at 0,0, so the box sits on the right and widens rightward
    expect(onMessageBoxResize).toHaveBeenCalledWith(
      expect.objectContaining({ width: 360, height: 906 }),
    );
  });

  // window's 460px room is all in use while the stored maximum is 480
  it("growing in a short window never lowers the stored maximum", async () => {
    await openDetail({ width: 340, height: 480 }, 460);
    const grip = must(
      container.querySelector('[aria-label="Resize message box"]'),
    );
    const fire = (type: string, x: number, y: number) =>
      act(() => {
        grip.dispatchEvent(
          new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }),
        );
      });
    fire("pointerdown", 0, 0);
    fire("pointermove", 50, 60);
    fire("pointerup", 50, 60);
    expect(onMessageBoxResize).toHaveBeenLastCalledWith(
      expect.objectContaining({ width: 390, height: 480 }),
    );
  });
});
