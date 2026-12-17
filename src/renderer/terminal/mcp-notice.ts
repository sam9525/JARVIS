import type { NoticeAction } from "./tab-actions";

export type TerminalNotice = {
  ownerId: string;
  text: string;
  action?: NoticeAction;
} | null;

/** The terminal notice after the MCP update note changes: shown on the main
 * workspace, cleared with the note, and never over a notice that waits on a
 * click (Close anyway). */
export function mcpNotice(
  current: TerminalNotice,
  note: string | null,
  mainId: string | null,
): TerminalNotice {
  if (current?.action) return current;
  if (note !== null && mainId !== null) return { ownerId: mainId, text: note };
  // only the update's own lines go with it; any other notice stays
  const ours =
    current?.text.startsWith("Updating MCP servers") ||
    current?.text.startsWith("MCP servers");
  return note === null && ours ? null : current;
}
