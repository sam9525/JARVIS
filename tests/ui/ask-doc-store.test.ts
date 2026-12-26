import { describe, expect, it } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { approvedDocClose } from "../../src/renderer/ui/ask-doc";
import { createAskDocStore } from "../../src/renderer/ui/ask-doc-store";

function prompt(over: Partial<AskPrompt> = {}): AskPrompt {
  return {
    sessionId: "s1",
    workspaceId: "d:/r",
    sessionKey: "k",
    questions: [
      { header: "Spec", question: "ok?", multiSelect: false, options: [] },
    ],
    ts: 1,
    ...over,
  };
}

function releaseGate(question: string): AskPrompt {
  return prompt({
    questions: [
      { header: "Release note", question, multiSelect: false, options: [] },
    ],
  });
}

describe("createAskDocStore", () => {
  it("ranks named, then written, then newest", () => {
    const store = createAskDocStore();
    store.asked(prompt({ newestDocs: { spec: "n" } }));
    expect(store.of("k").spec).toBe("n");
    store.wrote("k", "spec", "w");
    expect(store.of("k").spec).toBe("w");
    store.asked(prompt({ namedDocs: { spec: "m" } }));
    expect(store.of("k").spec).toBe("m");
  });

  it("replaces a newest guess with a later one", () => {
    const store = createAskDocStore();
    store.asked(prompt({ newestDocs: { spec: "n1" } }));
    store.asked(prompt({ newestDocs: { spec: "n2" } }));
    expect(store.of("k").spec).toBe("n2");
  });

  it("drops a guess the next question does not repeat", () => {
    const store = createAskDocStore();
    store.asked(prompt({ newestDocs: { spec: "n" } }));
    store.asked(prompt());
    expect(store.of("k").spec).toBeUndefined();
  });

  it("keeps the guess through the clear", () => {
    const store = createAskDocStore();
    store.asked(prompt({ newestDocs: { spec: "n" } }));
    store.asked(prompt({ questions: [] }));
    expect(store.of("k").spec).toBe("n");
  });

  it("forgets docs on a new session id", () => {
    const store = createAskDocStore();
    store.asked(
      prompt({ namedDocs: { spec: "m" }, newestDocs: { plan: "n" } }),
    );
    store.session("k", "s2");
    expect(store.of("k")).toEqual({});
  });

  it("keeps docs found before the first tool event", () => {
    const store = createAskDocStore();
    store.asked(
      prompt({ namedDocs: { spec: "m" }, newestDocs: { plan: "n" } }),
    );
    store.session("k", "s1");
    expect(store.of("k")).toEqual({ spec: "m", plan: "n" });
  });

  it("ignores the app's own prompts", () => {
    const store = createAskDocStore();
    store.session("k", "s1");
    store.wrote("k", "spec", "w");
    store.asked(prompt({ sessionId: "", source: "confirm" }));
    expect(store.of("k")).toEqual({ spec: "w" });
  });

  it("takes the release note from its question", () => {
    const store = createAskDocStore();
    store.asked(releaseGate("Approve the note at C:/tmp/rn.md?"));
    expect(store.of("k").release).toBe("C:/tmp/rn.md");
  });

  it("drops the previous release note", () => {
    const store = createAskDocStore();
    store.asked(releaseGate("Approve the note at C:/tmp/rn.md?"));
    store.asked(releaseGate("Approve the note?"));
    expect(store.of("k").release).toBeUndefined();
  });

  it("closes a preview opened from a guess on Approve", () => {
    const store = createAskDocStore();
    store.asked(prompt({ newestDocs: { spec: "n" } }));
    expect(
      approvedDocClose(
        [{ header: "Spec", label: "Approve" }],
        store.of("k"),
        "d:/r",
        { workspaceId: "d:/r", nodeId: "n" },
      ),
    ).toBe(true);
  });
});
