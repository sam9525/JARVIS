import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { createOpenAsks } from "../../src/main/open-asks";
import {
  openAsksPath,
  readOpenAsks,
  writeOpenAsks,
} from "../../src/main/open-asks-file";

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

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "open-asks-file-"));

describe("open asks file", () => {
  it("round-trips prompts with summary, namedDocs, and option reply", () => {
    const dir = tmp();
    const saved = {
      "w1#a": ask({
        summary: "s",
        namedDocs: { spec: "docs/x.md" },
        questions: [
          {
            question: "Go?",
            header: "Spec",
            multiSelect: false,
            options: [{ label: "Approve", description: "", reply: "yes" }],
          },
        ],
      }),
    };

    writeOpenAsks(dir, saved);

    expect(readOpenAsks(dir)).toEqual(saved);
  });

  it("round-trips a plain-text question", () => {
    const dir = tmp();
    const saved = {
      "w1#a": ask({
        source: "text",
        fromApp: undefined,
        newestDocs: { plan: "docs/y.md" },
        questions: [
          {
            question: "Merge now?",
            header: "",
            multiSelect: false,
            options: [],
            aside: true,
          },
        ],
      }),
    };
    writeOpenAsks(dir, saved);
    expect(readOpenAsks(dir)).toEqual(saved);
  });

  it("drops a confirm", () => {
    const dir = tmp();
    writeOpenAsks(dir, { "w1#a": ask({ source: "confirm" }) });
    expect(readOpenAsks(dir)).toEqual({});
  });

  it("reads a missing or corrupt file as empty", () => {
    expect(readOpenAsks(tmp())).toEqual({});

    const dir = tmp();
    writeFileSync(openAsksPath(dir), "{not json", "utf8");
    expect(readOpenAsks(dir)).toEqual({});
  });

  it("drops malformed entries and keeps only valid prompts", () => {
    const dir = tmp();
    const good = ask();
    writeFileSync(
      openAsksPath(dir),
      JSON.stringify({
        "w1#a": good,
        empty: ask({ sessionKey: "empty", questions: [] }),
        badTs: { ...ask({ sessionKey: "badTs" }), ts: "x" },
        noLabel: {
          ...ask({ sessionKey: "noLabel" }),
          questions: [
            {
              question: "Go?",
              header: "Spec",
              multiSelect: false,
              options: [{ description: "no label" }],
            },
          ],
        },
        badOptions: {
          ...ask({ sessionKey: "badOptions" }),
          questions: [
            {
              question: "Go?",
              header: "Spec",
              multiSelect: false,
              options: "no",
            },
          ],
        },
        nil: null,
        mismatch: ask({ sessionKey: "other" }),
      }),
      "utf8",
    );

    expect(readOpenAsks(dir)).toEqual({ "w1#a": good });
  });

  it("leaves the saved file unchanged and without a restored field after loading into a store", () => {
    const dir = tmp();
    const saved = { "w1#a": ask() };
    writeOpenAsks(dir, saved);

    const store = createOpenAsks(readOpenAsks(dir), (all) =>
      writeOpenAsks(dir, all),
    );
    expect(store.isRestored("w1#a")).toBe(true);

    const onDisk = JSON.parse(
      readFileSync(openAsksPath(dir), "utf8"),
    ) as Record<string, Record<string, unknown>>;
    expect(onDisk).toEqual(saved);
    expect("restored" in onDisk["w1#a"]).toBe(false);
    expect(readOpenAsks(dir)).toEqual(saved);
  });
});
