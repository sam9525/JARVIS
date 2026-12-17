import React, { useState } from "react";
import { callSignature } from "../../shared/call-signature";
import CodeLines from "../git/CodeLines";
import { looksLikeDiff } from "../git/parse-diff";
import { diffRowsOf, patchRowsOf } from "./diff-rows";
import { gitTargetOf, type GitTarget } from "./git-target";
import { patchCounts, type ScreenItem } from "./screen-state";

type ToolItem = Extract<ScreenItem, { kind: "tool" }>;

const BOX =
  "ml-2.5 mt-1 max-h-60 overflow-y-auto rounded-md border border-edge bg-abyss px-2 py-1.5";

export default function ToolRow({
  item,
  onOpenGit,
}: {
  item: ToolItem;
  onOpenGit?: (target: GitTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const { result } = item;
  const patch = result?.patch;
  const counts = patch ? patchCounts(patch) : null;
  const expandable = Boolean(patch || result?.text);
  const command = item.name === "Bash" ? item.input.command : undefined;
  const gitTarget = typeof command === "string" ? gitTargetOf(command) : null;
  const counted = counts ? `+${counts.added} −${counts.removed} ` : "";

  return (
    <div className="min-w-0">
      <button
        type="button"
        disabled={!expandable}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full min-w-0 items-center gap-2 border-l-2 bg-transparent px-2 py-0.5 text-left font-mono text-xs text-ink-muted ${
          result ? "border-edge" : "border-accent"
        } ${expandable ? "cursor-pointer" : "cursor-default"}`}
      >
        <span className={result?.isError ? "text-warm" : "text-accent"}>●</span>
        <span className="min-w-0 truncate">
          {callSignature(item.name, item.input)}
        </span>
        {expandable && (
          <span className="ml-auto whitespace-nowrap text-ink-dim">
            {counted}
            {open ? "▴" : "▾"}
          </span>
        )}
      </button>
      {open && patch && (
        <div className={BOX}>
          <CodeLines diff={patchRowsOf(patch)} />
        </div>
      )}
      {open && !patch && result?.text && (
        <div className={BOX}>
          {gitTarget && looksLikeDiff(result.text) ? (
            <>
              <CodeLines diff={diffRowsOf(result.text)} />
              <button
                type="button"
                onClick={() => onOpenGit?.(gitTarget)}
                className="mt-1.5 cursor-pointer bg-transparent p-0 font-mono text-[10px] uppercase tracking-widest text-accent-soft"
              >
                OPEN IN GIT PANEL
              </button>
            </>
          ) : (
            <CodeLines code={result.text} />
          )}
        </div>
      )}
    </div>
  );
}
