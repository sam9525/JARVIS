// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import ReviewPeersSettings from "../../src/renderer/ui/ReviewPeersSettings";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const getPeerModels = vi.fn();
const refreshPeerModel = vi.fn();
const setPeerModel = vi.fn();
(globalThis as any).window.jarvis = {
  getPeerModels,
  refreshPeerModel,
  setPeerModel,
};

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
  refreshPeerModel.mockReset().mockReturnValue(new Promise(() => undefined));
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

const note = (id: string): HTMLElement | null =>
  container.querySelector(`[data-testid="peer-model-note-${id}"]`);

const optionValues = (id: string): string[] =>
  Array.from(select(id).options).map((o) => o.value);

const change = async (id: string, value: string): Promise<void> => {
  await act(async () => {
    const el = select(id);
    Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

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

  it("shows the saved lists before a refresh answers", async () => {
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(select("claude").value).toBe("sonnet");
    expect(select("antigravity").value).toBe("gem-old");
    expect(select("codex").value).toBe("gpt-a");
    expect(refreshPeerModel).toHaveBeenCalledTimes(3);
    expect(refreshPeerModel).toHaveBeenCalledWith("claude");
    expect(refreshPeerModel).toHaveBeenCalledWith("antigravity");
    expect(refreshPeerModel).toHaveBeenCalledWith("codex");
  });

  it("a refresh replaces one company's list only", async () => {
    refreshPeerModel.mockImplementation((company: string) =>
      company === "codex"
        ? Promise.resolve({
            list: [...models.codex.list, { id: "gpt-c", label: "GPT-C" }],
            chosen: "gpt-a",
          })
        : new Promise(() => undefined),
    );
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(optionValues("codex")).toContain("gpt-c");
    expect(optionValues("claude")).toEqual(["sonnet", "opus"]);
  });

  it.each([
    ["rejects", () => Promise.reject(new Error("boom"))],
    ["error reply", () => Promise.resolve({ error: "unknown company" })],
  ])("a failed refresh keeps the saved list (%s)", async (_kind, reply) => {
    refreshPeerModel.mockImplementation((company: string) =>
      company === "codex" ? reply() : new Promise(() => undefined),
    );
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(optionValues("codex")).toEqual(["gpt-a", "gpt-b"]);
  });

  it("refreshes even when the saved lists cannot be read", async () => {
    getPeerModels.mockRejectedValue(new Error("disk"));
    refreshPeerModel.mockImplementation((company: string) =>
      company === "codex"
        ? Promise.resolve(models.codex)
        : new Promise(() => undefined),
    );
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(optionValues("codex")).toEqual(["gpt-a", "gpt-b"]);
    expect(select("codex").value).toBe("gpt-a");
  });

  it("names a gone model and what reviews use", async () => {
    getPeerModels.mockResolvedValue({
      ...models,
      antigravity: {
        list: [{ id: "gem-high", label: "Gemini High" }],
        chosen: "gem-high",
        gone: "gem-old",
      },
    });
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(select("antigravity").value).toBe("gem-old");
    expect(note("antigravity")?.textContent).toBe(
      "gem-old is gone. Reviews use Gemini High until you pick another.",
    );
  });

  it("asks for another model when the default is missing too", async () => {
    getPeerModels.mockResolvedValue({
      ...models,
      antigravity: {
        list: [{ id: "gem-high", label: "Gemini High" }],
        chosen: "gem-default",
        gone: "gem-old",
      },
    });
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(select("antigravity").value).toBe("gem-old");
    expect(note("antigravity")?.textContent).toBe(
      "gem-old is gone. Pick another model.",
    );
  });

  it("says when a default nobody picked is not listed", async () => {
    getPeerModels.mockResolvedValue({
      ...models,
      antigravity: {
        list: [{ id: "gem-high", label: "Gemini High" }],
        chosen: "gem-default",
      },
    });
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(select("antigravity").value).toBe("gem-default");
    expect(note("antigravity")?.textContent).toBe(
      "The default gem-default is not in the list. Pick a model.",
    );
  });

  it("says nothing when the list is empty", async () => {
    getPeerModels.mockResolvedValue({
      ...models,
      antigravity: { list: [], chosen: "gem-old" },
    });
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(select("antigravity").value).toBe("gem-old");
    expect(note("antigravity")).toBeNull();
  });

  it("the default can be picked while a gone model is shown", async () => {
    getPeerModels.mockResolvedValue({
      ...models,
      antigravity: {
        list: [{ id: "gem-high", label: "Gemini High" }],
        chosen: "gem-high",
        gone: "gem-old",
      },
    });
    await act(async () => root.render(<ReviewPeersSettings />));
    expect(note("antigravity")).not.toBeNull();
    await change("antigravity", "gem-high");
    expect(setPeerModel).toHaveBeenCalledWith("antigravity", "gem-high");
    expect(note("antigravity")).toBeNull();
  });

  it("the line returns when saving the pick fails", async () => {
    getPeerModels.mockResolvedValue({
      ...models,
      antigravity: {
        list: [{ id: "gem-high", label: "Gemini High" }],
        chosen: "gem-high",
        gone: "gem-old",
      },
    });
    setPeerModel.mockResolvedValue({ error: "x" });
    await act(async () => root.render(<ReviewPeersSettings />));
    await change("antigravity", "gem-high");
    expect(setPeerModel).toHaveBeenCalledWith("antigravity", "gem-high");
    expect(note("antigravity")?.textContent).toBe(
      "gem-old is gone. Reviews use Gemini High until you pick another.",
    );
  });

  it("a pick survives a refresh that still lists it", async () => {
    let resolveCodex!: (v: unknown) => void;
    refreshPeerModel.mockImplementation((company: string) =>
      company === "codex"
        ? new Promise((r) => {
            resolveCodex = r;
          })
        : new Promise(() => undefined),
    );
    await act(async () => root.render(<ReviewPeersSettings />));
    await change("codex", "gpt-b");
    await act(async () => {
      resolveCodex({ list: models.codex.list, chosen: "gpt-a" });
    });
    expect(select("codex").value).toBe("gpt-b");
  });

  it("a pick missing from a refreshed list gives way to main's entry", async () => {
    let resolveCodex!: (v: unknown) => void;
    refreshPeerModel.mockImplementation((company: string) =>
      company === "codex"
        ? new Promise((r) => {
            resolveCodex = r;
          })
        : new Promise(() => undefined),
    );
    await act(async () => root.render(<ReviewPeersSettings />));
    await change("codex", "gpt-b");
    await act(async () => {
      resolveCodex({
        list: [{ id: "gpt-a", label: "GPT-A" }],
        chosen: "gpt-a",
        gone: "gpt-b",
      });
    });
    expect(select("codex").value).toBe("gpt-b");
    expect(note("codex")?.textContent).toBe(
      "gpt-b is gone. Reviews use GPT-A until you pick another.",
    );
  });

  it("closing before the saved lists arrive starts no refresh", async () => {
    let resolveSaved!: (v: unknown) => void;
    getPeerModels.mockReturnValue(
      new Promise((r) => {
        resolveSaved = r;
      }),
    );
    const localContainer = document.createElement("div");
    document.body.appendChild(localContainer);
    const localRoot = createRoot(localContainer);
    try {
      act(() => localRoot.render(<ReviewPeersSettings />));
      act(() => localRoot.unmount());
      await act(async () => {
        resolveSaved(models);
        await Promise.resolve();
      });
      expect(refreshPeerModel).not.toHaveBeenCalled();
    } finally {
      localContainer.remove();
    }
  });
});
