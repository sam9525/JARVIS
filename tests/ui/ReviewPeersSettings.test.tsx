// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ReviewPeersSettings from "../../src/renderer/ui/ReviewPeersSettings";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const getPeerModels = vi.fn();
const setPeerModel = vi.fn();
(globalThis as any).window.jarvis = { getPeerModels, setPeerModel };

const models = {
  claude: {
    list: [
      { id: "sonnet", label: "Sonnet" },
      { id: "opus", label: "Opus" },
    ],
    chosen: "sonnet",
  },
  antigravity: {
    list: [{ id: "gem-high", label: "Gemini High" }],
    chosen: "gem-old",
  },
  codex: {
    list: [
      { id: "gpt-a", label: "GPT-A" },
      { id: "gpt-b", label: "GPT-B" },
    ],
    chosen: "gpt-a",
  },
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  getPeerModels.mockReset().mockResolvedValue(models);
  setPeerModel.mockReset().mockResolvedValue({});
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

const select = (id: string): HTMLSelectElement =>
  container.querySelector(`[data-testid="peer-model-${id}"]`)!;

describe("ReviewPeersSettings", () => {
  it("renders before the lists arrive without throwing", () => {
    getPeerModels.mockReturnValue(new Promise(() => undefined));
    act(() => root.render(<ReviewPeersSettings />));
    expect(container.textContent).toContain("Review peers");
    expect(container.querySelectorAll("select")).toHaveLength(3);
  });

  it("shows each chosen model in a labelled select", async () => {
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(container.textContent).toContain("Claude");
    expect(container.textContent).toContain("Antigravity");
    expect(container.textContent).toContain("Codex");
    expect(select("claude").value).toBe("sonnet");
    expect(select("codex").value).toBe("gpt-a");
  });

  it("keeps a chosen model that the list lacks as an option", async () => {
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(select("antigravity").value).toBe("gem-old");
  });

  it("saves the pick when a select changes", async () => {
    await act(async () => root.render(<ReviewPeersSettings />));
    await act(async () => {
      const el = select("codex");
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )!.set!.call(el, "gpt-b");
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(setPeerModel).toHaveBeenCalledWith("codex", "gpt-b");
    expect(select("codex").value).toBe("gpt-b");
  });

  const pickGptB = async (): Promise<void> => {
    await act(async () => root.render(<ReviewPeersSettings />));
    await act(async () => {
      const el = select("codex");
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )!.set!.call(el, "gpt-b");
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("reverts the pick when the save replies with an error", async () => {
    setPeerModel.mockResolvedValue({ error: "unsafe model name" });
    await pickGptB();
    expect(select("codex").value).toBe("gpt-a");
  });

  it("reverts the pick when the save rejects", async () => {
    setPeerModel.mockRejectedValue(new Error("ipc"));
    await pickGptB();
    expect(select("codex").value).toBe("gpt-a");
  });
});
