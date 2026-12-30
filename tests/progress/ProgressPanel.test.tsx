// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProgressPanel from "../../src/renderer/progress/ProgressPanel";
import type { SessionTab } from "../../src/renderer/terminal/session-tabs";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const tab = (key: string): SessionTab => ({
  key,
  label: key,
  kind: "idle",
  workspaceId: "w1",
});

describe("ProgressPanel content height", () => {
  let root: Root;
  let container: HTMLElement;
  let rowHeight: number;

  beforeEach(() => {
    rowHeight = 60;
    (window as unknown as { jarvis: unknown }).jarvis = {
      onPipelines: () => () => undefined,
      getPipelines: async () => [],
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    // jsdom lays nothing out, so derive each element's height from its rows
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return (
          this.querySelectorAll('[data-testid="progress-row"]').length *
          rowHeight
        );
      },
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("reports its content height, and again when tabs come and go", async () => {
    const onContentHeight = vi.fn();
    const show = (n: number) =>
      act(async () =>
        root.render(
          <ProgressPanel
            tabs={Array.from({ length: n }, (_, i) => tab(`t${i}`))}
            view="chips"
            onContentHeight={onContentHeight}
            onReview={vi.fn()}
          />,
        ),
      );
    await show(1);
    expect(onContentHeight).toHaveBeenLastCalledWith(60);
    await show(5);
    expect(onContentHeight).toHaveBeenLastCalledWith(300);
    await show(1);
    expect(onContentHeight).toHaveBeenLastCalledWith(60);
  });

  it("reports again when the view switches", async () => {
    const onContentHeight = vi.fn();
    const tabs = [tab("t0")];
    await act(async () =>
      root.render(
        <ProgressPanel
          tabs={tabs}
          view="chips"
          onContentHeight={onContentHeight}
          onReview={vi.fn()}
        />,
      ),
    );
    expect(onContentHeight).toHaveBeenLastCalledWith(60);

    rowHeight = 90;
    await act(async () =>
      root.render(
        <ProgressPanel
          tabs={tabs}
          view="flow"
          onContentHeight={onContentHeight}
          onReview={vi.fn()}
        />,
      ),
    );
    expect(onContentHeight).toHaveBeenLastCalledWith(90);
  });
});
