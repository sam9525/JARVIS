import { describe, expect, it } from "vitest";
import {
  antigravityLimit,
  antigravityLogLimit,
  codexLimit,
} from "../../../src/main/agents/usage-limit-text";

const codexLine = (message: string, info: unknown = "usage_limit_exceeded") =>
  JSON.stringify({
    timestamp: "2026-12-28T05:01:44.399Z",
    type: "event_msg",
    payload: {
      type: "task_complete",
      last_agent_message: null,
      error: { message, codex_error_info: info },
    },
  });
const AT = Date.parse("2026-12-28T05:01:44.399Z");
const HIT =
  "You’ve hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus), or try again at ";

describe("codexLimit", () => {
  it("reads both date forms and a missing reset", () => {
    expect(codexLimit(codexLine(HIT + "4:32 PM."))).toEqual({
      at: AT,
      error: "usage_limit: 4:32 PM",
    });
    expect(codexLimit(codexLine(HIT + "Dec 28th, 2026 4:32 PM."))).toEqual({
      at: AT,
      error: "usage_limit: Dec 28th, 2026 4:32 PM",
    });
    expect(codexLimit(codexLine("You’ve hit your usage limit."))).toEqual({
      at: AT,
      error: "usage_limit",
    });
    expect(codexLimit(codexLine(HIT + "4:32 PM.") + "\r")?.error).toBe(
      "usage_limit: 4:32 PM",
    );
  });

  it("ignores every other Codex line", () => {
    expect(
      codexLimit(codexLine("Server error", "internal_server_error")),
    ).toBeNull();
    expect(
      codexLimit(
        '{"type":"event_msg","payload":{"type":"task_complete","last_agent_message":"done"}}',
      ),
    ).toBeNull();
    expect(
      codexLimit('{"type":"event_msg","payload":{"type":"turn_aborted"}}'),
    ).toBeNull();
    // an agent quoting a limit line is a message, not a turn end
    expect(
      codexLimit(
        JSON.stringify({
          type: "response_item",
          payload: { text: codexLine(HIT + "4:32 PM.") },
        }),
      ),
    ).toBeNull();
    expect(codexLimit("{broken")).toBeNull();
  });
});

const QUOTA =
  "generating and executing: transport error (ResourceExhausted, HTTP 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 1h32m27s.: RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 1h32m27s.";
const LOG = `E1223 02:22:07.176132   27092 errorreport.go:271] agent executor error: ${QUOTA}`;
const NOON = new Date(2026, 11, 28, 12, 0, 0);
const LATE = new Date(2026, 11, 28, 23, 0, 0);

describe("antigravityLimit", () => {
  it("turns the Antigravity reset into a clock time", () => {
    expect(antigravityLimit(QUOTA, NOON)).toBe("usage_limit: 1:32 PM");
    expect(antigravityLimit(QUOTA, LATE)).toBe("usage_limit: Dec 29, 12:32 AM");
    expect(
      antigravityLimit(
        "RESOURCE_EXHAUSTED (code 429): Individual quota reached.",
        NOON,
      ),
    ).toBe("usage_limit");
    expect(
      antigravityLimit(
        "RESOURCE_EXHAUSTED (code 429): No capacity available",
        NOON,
      ),
    ).toBeNull();
    expect(antigravityLimit("boom", NOON)).toBeNull();
  });

  it("needs the log's own marker at the start of the line", () => {
    expect(antigravityLogLimit(LOG, NOON)).toBe("usage_limit: 1:32 PM");
    expect(antigravityLogLimit(LOG + "\r", NOON)).toBe("usage_limit: 1:32 PM");
    expect(antigravityLogLimit(QUOTA, NOON)).toBeNull();
    expect(
      antigravityLogLimit(`I1223 02:22:07.1 1 tool.go:9] output: ${LOG}`, NOON),
    ).toBeNull();
    expect(
      antigravityLogLimit(LOG.replace("errorreport.go:271", "tool.go:9"), NOON),
    ).toBeNull();
    expect(
      antigravityLogLimit(LOG.replace("agent executor error: ", ""), NOON),
    ).toBeNull();
  });
});

it("needs the exhausted code and the quota words on one line", () => {
  expect(antigravityLimit("Individual quota reached.", NOON)).toBeNull();
  expect(
    antigravityLimit("RESOURCE_EXHAUSTED: boom\nquota reached", NOON),
  ).toBeNull();
  expect(
    antigravityLimit("boom\nRESOURCE_EXHAUSTED: Team quota reached.", NOON),
  ).toBe("usage_limit");
});
