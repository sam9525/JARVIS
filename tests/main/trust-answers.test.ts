import { describe, expect, it } from "vitest";
import {
  TRUST_ANSWER_TTL_MS,
  createTrustAnswers,
  trustedRootOf,
} from "../../src/main/trust-answers";
import type { RawHookEvent } from "../../src/main/event-mapper";
import {
  TRUST_HEADER,
  TRUST_NO,
  TRUST_YES,
  trustQuestion,
} from "../../src/shared/trust-header";

const trustQ = (
  question: string,
  header = TRUST_HEADER,
  options = [
    { label: TRUST_YES, description: "" },
    { label: TRUST_NO, description: "" },
  ],
) => ({
  question,
  header,
  multiSelect: false,
  options,
});

const postAsk = (
  questions: unknown[],
  answers?: Record<string, string>,
  extra: Partial<RawHookEvent> = {},
): RawHookEvent => ({
  session_id: "s1",
  cwd: "D:\\vault",
  hook_event_name: "PostToolUse",
  tool_name: "AskUserQuestion",
  tool_input: { questions },
  tool_response: { questions, ...(answers ? { answers } : {}) },
  ...extra,
});

describe("trust-header", () => {
  it("formats the exact trust question", () => {
    expect(TRUST_HEADER).toBe("Trust");
    expect(TRUST_YES).toBe("Trust");
    expect(TRUST_NO).toBe("Don't trust");
    expect(trustQuestion("D:\\r")).toBe("Trust D:\\r for Antigravity?");
  });
});

describe("trustedRootOf", () => {
  it("returns the root when the Trust question is answered Trust", () => {
    const q = trustQuestion("D:\\r");
    const raw = postAsk([trustQ(q)], { [q]: TRUST_YES });
    expect(trustedRootOf(raw)).toBe("D:\\r");
  });

  it("returns null when answered Don't trust", () => {
    const q = trustQuestion("D:\\r");
    const raw = postAsk([trustQ(q)], { [q]: TRUST_NO });
    expect(trustedRootOf(raw)).toBeNull();
  });

  it("returns null when the header is not Trust", () => {
    const q = trustQuestion("D:\\r");
    const raw = postAsk([trustQ(q, "Spec")], { [q]: TRUST_YES });
    expect(trustedRootOf(raw)).toBeNull();
  });

  it("returns null when the question text does not match", () => {
    const raw = postAsk([trustQ("Continue?")], { "Continue?": TRUST_YES });
    expect(trustedRootOf(raw)).toBeNull();
  });

  it("returns null when the answer is only in tool_input.answers", () => {
    const q = trustQuestion("D:\\r");
    const questions = [trustQ(q)];
    const raw: RawHookEvent = {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PostToolUse",
      tool_name: "AskUserQuestion",
      tool_input: { questions, answers: { [q]: TRUST_YES } },
      tool_response: { questions },
    };
    expect(trustedRootOf(raw)).toBeNull();
  });

  it("reads questions from tool_input when tool_response omits them", () => {
    const q = trustQuestion("D:\\r");
    const raw: RawHookEvent = {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PostToolUse",
      tool_name: "AskUserQuestion",
      tool_input: { questions: [trustQ(q)] },
      tool_response: { answers: { [q]: TRUST_YES } },
    };
    expect(trustedRootOf(raw)).toBe("D:\\r");
  });

  it("matches a trimmed case-insensitive Trust question among multiple questions", () => {
    const q = trustQuestion("D:\\r");
    const raw = postAsk(
      [
        trustQ("Open both?", "Peers", [
          { label: "Open both", description: "" },
          { label: "Not now", description: "" },
        ]),
        trustQ(q, " trust "),
      ],
      { "Open both?": "Open both", [q]: TRUST_YES },
    );
    expect(trustedRootOf(raw)).toBe("D:\\r");
  });
});

describe("createTrustAnswers", () => {
  it("normalizes roots and consumes a record on the first take", () => {
    const trust = createTrustAnswers(() => 1_000);
    trust.note("k", "D:\\r");
    expect(trust.take("k", "d:/r/")).toBe(true);
    expect(trust.take("k", "d:/r/")).toBe(false);
  });

  it("rejects mismatched roots and unknown session keys", () => {
    const trust = createTrustAnswers(() => 1_000);
    trust.note("k", "D:\\r");
    expect(trust.take("k", "D:\\other")).toBe(false);
    expect(trust.take("other", "D:\\r")).toBe(false);
  });

  it("expires records strictly after TRUST_ANSWER_TTL_MS", () => {
    let t = 10_000;
    const trust = createTrustAnswers(() => t);
    trust.note("k", "D:\\r");
    t = 10_000 + TRUST_ANSWER_TTL_MS + 1;
    expect(trust.take("k", "D:\\r")).toBe(false);

    t = 20_000;
    trust.note("k", "D:\\r");
    t = 20_000 + TRUST_ANSWER_TTL_MS;
    expect(trust.take("k", "D:\\r")).toBe(true);
  });

  it("peek does not consume a fresh record", () => {
    const trust = createTrustAnswers(() => 1_000);
    trust.note("k", "D:\\r");
    expect(trust.peek("k", "D:\\r")).toBe(true);
    expect(trust.peek("k", "D:\\r")).toBe(true);
  });
});
