import { describe, expect, it, vi } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { createOpenAsks } from "../../src/main/open-asks";

const ask = (over: Partial<AskPrompt> = {}): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1#a",
  sessionId: "s1",
  questions: [
    {
      question: "Go?",
      header: "Spec",
      multiSelect: false,
      options: [{ label: "Approve", description: "" }],
    },
  ],
  fromApp: true,
  ts: 100,
  ...over,
});
const clear = (over: Partial<AskPrompt> = {}) =>
  ask({ questions: [], ts: 200, ...over });

describe("open asks store", () => {
  it("stores an asked prompt as live and notifies once", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);

    store.asked(ask());

    expect(store.get("w1#a")).toEqual(ask());
    expect(store.isRestored("w1#a")).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ "w1#a": ask() });
  });

  it("drops the offered key when storing an asked prompt", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);

    store.asked(ask({ offered: true }));

    const kept = store.get("w1#a");
    expect(kept).toEqual(ask());
    expect("offered" in (kept ?? {})).toBe(false);
    expect(onChange).toHaveBeenCalledWith({ "w1#a": ask() });
  });

  it("replaces an earlier prompt and clears restored on a fresh ask", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);
    store.asked(ask());
    store.asked(ask({ ts: 101 }));
    expect(store.get("w1#a")).toEqual(ask({ ts: 101 }));

    const loaded = createOpenAsks({ "w1#a": ask() }, vi.fn());
    expect(loaded.isRestored("w1#a")).toBe(true);
    loaded.asked(ask({ ts: 101 }));
    expect(loaded.get("w1#a")).toEqual(ask({ ts: 101 }));
    expect(loaded.isRestored("w1#a")).toBe(false);
  });

  it("ignores confirm, Trust, and non-app tool prompts, but keeps text prompts", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);

    store.asked(ask({ source: "confirm" }));
    store.asked(
      ask({
        questions: [
          {
            question: "Trust folder?",
            header: "Trust",
            multiSelect: false,
            options: [{ label: "Trust", description: "" }],
          },
        ],
      }),
    );
    store.asked(ask({ fromApp: undefined }));

    expect(store.get("w1#a")).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();

    const text = ask({ source: "text", fromApp: undefined });
    store.asked(text);
    expect(store.get("w1#a")).toEqual(text);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ "w1#a": text });
  });

  it("refines a matching prompt, drops offered, and ignores mismatches or ended keys", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);
    store.asked(ask());
    onChange.mockClear();

    store.refined(ask({ summary: "s" }));
    expect(store.get("w1#a")).toEqual(ask({ summary: "s" }));
    expect(onChange).toHaveBeenCalledTimes(1);

    store.refined(ask({ summary: "s2", offered: true }));
    const kept = store.get("w1#a");
    expect(kept).toEqual(ask({ summary: "s2" }));
    expect("offered" in (kept ?? {})).toBe(false);

    onChange.mockClear();
    store.refined(ask({ ts: 101, summary: "other" }));
    store.refined(ask({ questions: [], summary: "empty" }));
    expect(store.get("w1#a")).toEqual(ask({ summary: "s2" }));
    expect(onChange).not.toHaveBeenCalled();

    store.ended("w1#a");
    onChange.mockClear();
    store.refined(ask({ summary: "after" }));
    expect(store.get("w1#a")).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("forgets on matching sessionId clear and ignores empty or mismatched sessionId", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);
    store.asked(ask());
    onChange.mockClear();

    store.cleared(clear({ sessionId: "" }));
    store.cleared(clear({ sessionId: "s2" }));
    expect(store.get("w1#a")).toEqual(ask());
    expect(onChange).not.toHaveBeenCalled();

    store.cleared(clear());
    expect(store.get("w1#a")).toBeUndefined();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({});
  });

  it("applies text clears only to live text questions and loaded questions", () => {
    const liveToolChange = vi.fn();
    const liveTool = createOpenAsks({}, liveToolChange);
    liveTool.asked(ask());
    liveToolChange.mockClear();
    liveTool.cleared(clear({ source: "text" }));
    expect(liveTool.get("w1#a")).toEqual(ask());
    expect(liveToolChange).not.toHaveBeenCalled();

    const liveTextChange = vi.fn();
    const liveText = createOpenAsks({}, liveTextChange);
    liveText.asked(ask({ source: "text", fromApp: undefined }));
    liveTextChange.mockClear();
    liveText.cleared(clear({ source: "text" }));
    expect(liveText.get("w1#a")).toBeUndefined();
    expect(liveTextChange).toHaveBeenCalledTimes(1);

    const loadedToolChange = vi.fn();
    const loadedTool = createOpenAsks({ "w1#a": ask() }, loadedToolChange);
    loadedTool.cleared(clear({ source: "text" }));
    expect(loadedTool.get("w1#a")).toBeUndefined();
    expect(loadedToolChange).toHaveBeenCalledTimes(1);
  });

  it("forgets live tool and loaded text questions on escape, leaving live text questions", () => {
    const liveToolChange = vi.fn();
    const liveTool = createOpenAsks({}, liveToolChange);
    liveTool.asked(ask());
    liveToolChange.mockClear();
    liveTool.escaped("w1#a");
    expect(liveTool.get("w1#a")).toBeUndefined();
    expect(liveToolChange).toHaveBeenCalledTimes(1);

    const loadedTextChange = vi.fn();
    const loadedText = createOpenAsks(
      { "w1#a": ask({ source: "text", fromApp: undefined }) },
      loadedTextChange,
    );
    loadedText.escaped("w1#a");
    expect(loadedText.get("w1#a")).toBeUndefined();
    expect(loadedTextChange).toHaveBeenCalledTimes(1);

    const liveTextChange = vi.fn();
    const liveText = createOpenAsks({}, liveTextChange);
    const text = ask({ source: "text", fromApp: undefined });
    liveText.asked(text);
    liveTextChange.mockClear();
    liveText.escaped("w1#a");
    expect(liveText.get("w1#a")).toEqual(text);
    expect(liveTextChange).not.toHaveBeenCalled();
  });

  it("does not notify when ending an unknown key", () => {
    const onChange = vi.fn();
    const store = createOpenAsks({}, onChange);

    store.ended("unknown");

    expect(onChange).not.toHaveBeenCalled();
  });

  it("marks initial entries as restored and retains matching keys", () => {
    const onChange = vi.fn();
    const w2 = ask({ sessionKey: "w2" });
    const store = createOpenAsks({ "w1#a": ask(), w2 }, onChange);

    expect(store.isRestored("w1#a")).toBe(true);
    expect(store.isRestored("w2")).toBe(true);
    expect(onChange).not.toHaveBeenCalled();

    store.retain((key) => key === "w2");
    expect(store.get("w1#a")).toBeUndefined();
    expect(store.isRestored("w1#a")).toBe(false);
    expect(store.get("w2")).toEqual(w2);
    expect(store.isRestored("w2")).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ w2 });

    onChange.mockClear();
    store.retain((key) => key === "w2");
    expect(onChange).not.toHaveBeenCalled();
  });
});
