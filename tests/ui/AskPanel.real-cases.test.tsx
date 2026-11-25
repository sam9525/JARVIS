// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import AskPanel from "../../src/renderer/ui/AskPanel";
import { mapTextQuestion } from "../../src/main/text-question-mapper";
import { buildWorkspaces } from "../../src/main/workspaces";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

interface RealCase {
  name: string;
  source: string;
  message: string;
  expect: null | { question: string; options: string[] };
}

const cases: RealCase[] = JSON.parse(
  readFileSync(
    join(__dirname, "../fixtures/text-question/real-cases.json"),
    "utf8",
  ),
);
const workspaces = buildWorkspaces("D:\\vault", [
  { name: "proj", path: "D:\\proj" },
]);
const noop = () => undefined;

describe("real plain-text replies through the mapper and the panel", () => {
  it.each(cases)("$name", async ({ message, expect: want }) => {
    const prompt = mapTextQuestion(
      {
        session_id: "s1",
        cwd: "D:\\proj",
        hook_event_name: "Stop",
        last_assistant_message: message,
      },
      workspaces,
    );
    if (want === null) {
      expect(prompt?.questions).toEqual([]);
      return;
    }
    expect(prompt).not.toBeNull();
    if (!prompt) return;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <AskPanel prompt={prompt} workspaceName="w" onAnswer={noop} />,
        );
      });
      const question = container.querySelector('[data-testid="ask-question"]');
      // <br> adds no text, so the newlines drop out of the comparison.
      expect(question?.textContent).toBe(
        want.question.replace(/\*\*|`|\n/g, ""),
      );
      expect(
        container.querySelectorAll('[data-testid^="ask-option-"]').length,
      ).toBe(want.options.length);
      want.options.forEach((label, i) => {
        const option = container.querySelector(
          `[data-testid="ask-option-${i}"]`,
        );
        expect(option?.firstElementChild?.textContent).toBe(
          label.replace(/`/g, ""),
        );
      });
      expect(container.textContent).not.toContain("**");
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
