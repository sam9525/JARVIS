import { promises as fs } from "node:fs";
import path from "node:path";
import type { McpTarget } from "./mcp-targets";
import type { UpdateResult } from "./mcp-update";

const RUNNING_NOTE = "Updating MCP servers…";

const dayPath = (userData: string): string =>
  path.join(userData, "mcp-update.json");

/** The last day (YYYY-MM-DD) whose MCP update check finished, or null. */
export async function readLastChecked(
  userData: string,
): Promise<string | null> {
  try {
    const day = JSON.parse(
      await fs.readFile(dayPath(userData), "utf8"),
    )?.lastChecked;
    return typeof day === "string" ? day : null;
  } catch {
    return null;
  }
}

export async function writeLastChecked(
  userData: string,
  day: string,
): Promise<void> {
  await fs.writeFile(
    dayPath(userData),
    JSON.stringify({ lastChecked: day }),
    "utf8",
  );
}

/** Runs the MCP update once per day and reports through `show`: the running
 * line first, then the result, or null to clear it. Never rejects, so a
 * failure here can never stop the sessions that wait for it. */
export async function dailyMcpUpdate(opts: {
  userData: string;
  today: string;
  resolve: () => Promise<McpTarget[]>;
  update: (targets: McpTarget[]) => Promise<UpdateResult>;
  show: (note: string | null) => void;
}): Promise<void> {
  if ((await readLastChecked(opts.userData)) === opts.today) return;
  opts.show(RUNNING_NOTE);
  try {
    const targets = await opts.resolve();
    const result =
      targets.length === 0
        ? { checked: true, note: null }
        : await opts.update(targets);
    if (result.checked) await writeLastChecked(opts.userData, opts.today);
    opts.show(result.note);
  } catch (err) {
    console.error("[jarvis] MCP update failed:", err);
    opts.show(null);
  }
}
