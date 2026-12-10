import { describe, expect, it } from "vitest";
import { mcpNotice } from "../../src/renderer/terminal/mcp-notice";

describe("mcpNotice", () => {
  it("shows the note on the main workspace", () => {
    expect(mcpNotice(null, "MCP servers updated: a 1→2", "self")).toEqual({
      ownerId: "self",
      text: "MCP servers updated: a 1→2",
    });
  });

  it("clears its own notice when the note goes away", () => {
    expect(
      mcpNotice(
        { ownerId: "self", text: "Updating MCP servers…" },
        null,
        "self",
      ),
    ).toBeNull();
  });

  it("never replaces a notice that carries an action", () => {
    const pending = {
      ownerId: "p1",
      text: "Close anyway?",
      action: { label: "Close anyway", run: () => undefined },
    };
    expect(mcpNotice(pending, "MCP servers updated: a 1→2", "self")).toBe(
      pending,
    );
    expect(mcpNotice(pending, null, "self")).toBe(pending);
  });

  it("keeps another notice on the main tab when there is no note", () => {
    const other = { ownerId: "self", text: "Tab closed" };
    expect(mcpNotice(other, null, "self")).toBe(other);
  });

  it("does nothing without a main workspace", () => {
    expect(mcpNotice(null, "MCP servers updated: a 1→2", null)).toBeNull();
  });
});
