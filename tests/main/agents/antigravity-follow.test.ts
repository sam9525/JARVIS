import { describe, expect, it, vi } from "vitest";
import { followAntigravity } from "../../../src/main/agents/antigravity-follow";
import { parseAntigravityLine } from "../../../src/main/agents/antigravity-feed";

const home = "C:\\Users\\user";
const inBrain =
  "C:/Users/user/.gemini/antigravity-cli/brain/abc/.system_generated/logs/transcript_full.jsonl";

const target = () => ({ follow: vi.fn(), poke: vi.fn() });
const event = (transcriptPath?: string, fromApp = true) => ({
  sessionKey: "k",
  fromApp,
  ...(transcriptPath === undefined ? {} : { transcriptPath }),
});

describe("followAntigravity", () => {
  it("follows a transcript inside the brain folder with the Antigravity parser", () => {
    const feed = target();
    followAntigravity(feed, home, event(inBrain), true);
    expect(feed.follow).toHaveBeenCalledWith(
      "k",
      inBrain,
      parseAntigravityLine,
    );
  });

  it("never follows a path outside the brain folder", () => {
    for (const outside of [
      "C:/Users/user/.claude/projects/x/session.jsonl",
      "C:/Users/user/.gemini/antigravity-cli/brain/../secrets.jsonl",
      "C:/Users/user/.gemini/antigravity-cli/brainy/x.jsonl",
    ]) {
      const feed = target();
      followAntigravity(feed, home, event(outside), true);
      expect(feed.follow).not.toHaveBeenCalled();
    }
  });

  it("only pokes when the event has no transcript path", () => {
    const feed = target();
    followAntigravity(feed, home, event(), true);
    expect(feed.follow).not.toHaveBeenCalled();
    expect(feed.poke).toHaveBeenCalledWith("k");
  });

  it("ignores a dead session and events from outside the app", () => {
    const feed = target();
    followAntigravity(feed, home, event(inBrain), false);
    followAntigravity(feed, home, event(inBrain, false), true);
    expect(feed.follow).not.toHaveBeenCalled();
    expect(feed.poke).not.toHaveBeenCalled();
  });
});
