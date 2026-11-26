import { autoAnswerOutput } from "./auto-answer";
import { approvedGates, type AutoApproval } from "./auto-approvals";
import type { RawHookEvent } from "./event-mapper";
import { createImpactGate } from "./impact-gate";
import { parseSessionKey } from "../shared/session-key";
import type { DocKind } from "../shared/doc-kind";
import type { Workspace } from "../shared/types";

export interface HookReplyDeps {
  autoAnswerOn(): boolean;
  workspaces(): Workspace[];
  sessionOf(key: string): { workspaceId: string; cwd: string } | undefined;
  topicOf(key: string): string;
  exists(absPath: string): boolean;
  noteAutoApproved(sessionKey: string, gates: DocKind[]): void;
  appendApprovals(entries: AutoApproval[]): void;
  now(): number;
}

/** What a hook answers with: auto mode's answer wins, else the impact check's
 * refusal. The gate sees every event so it learns what impact calls named. */
export function createHookReply(deps: HookReplyDeps) {
  const gate = createImpactGate({
    workspaceOf: (key) => {
      const id = deps.sessionOf(key)?.workspaceId;
      return deps.workspaces().find((w) => w.id === id);
    },
    cwdOf: (key) => deps.sessionOf(key)?.cwd,
    exists: deps.exists,
  });

  return {
    reply(raw: RawHookEvent): unknown | null {
      gate.observe(raw);
      if (deps.autoAnswerOn()) {
        const answer = autoAnswerOutput(raw, deps.workspaces());
        if (answer) {
          recordApprovals(raw);
          return answer;
        }
      }
      return gate.reply(raw);
    },
    forget: (key: string): void => gate.forget(key),
  };

  function recordApprovals(raw: RawHookEvent): void {
    const key = raw.jarvis_session;
    const gates = approvedGates(raw);
    if (!key || gates.length === 0) return;
    const session = deps.sessionOf(key);
    const workspace = deps
      .workspaces()
      .find((w) => w.id === session?.workspaceId);
    const label = parseSessionKey(key, [session?.workspaceId ?? ""]).label;
    const at = deps.now();
    deps.appendApprovals(
      gates.map((g) => ({
        workspace: workspace?.name ?? "",
        session: label,
        topic: deps.topicOf(key),
        gate: g,
        at,
      })),
    );
    const docGates = gates.filter((g): g is DocKind => g !== "review");
    if (docGates.length > 0) deps.noteAutoApproved(key, docGates);
  }
}
