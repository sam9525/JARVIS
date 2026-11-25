import React from "react";
import { DIFF_ADD, DIFF_DEL } from "./diff-tones";
import { MAX_DIFF_ROWS, type DiffLine } from "./parse-diff";

type Props =
  | { diff: DiffLine[]; code?: undefined; startLine?: undefined }
  | { code: string; startLine?: number; diff?: undefined };

const TEXT = "whitespace-pre-wrap [overflow-wrap:anywhere]";
const NUMBER = "text-right text-ink-dim select-none";
const GRID =
  "grid gap-x-2 font-[Consolas,monospace] text-[11.5px] leading-[1.5]";

function toneOf(kind: DiffLine["kind"]): string {
  if (kind === "add") return DIFF_ADD;
  if (kind === "del") return DIFF_DEL;
  if (kind === "hunk") return "text-accent-soft";
  return "text-ink-dim";
}

function prefixOf(kind: DiffLine["kind"]): string {
  if (kind === "add") return "+";
  if (kind === "del") return "-";
  if (kind === "ctx") return " ";
  return "";
}

function DiffRows({ diff }: { diff: DiffLine[] }) {
  const shown = diff.slice(0, MAX_DIFF_ROWS);
  return (
    <div
      className={GRID}
      style={{ gridTemplateColumns: "26px 26px minmax(0, 1fr)" }}
    >
      {shown.map((line, i) =>
        line.kind === "hunk" || line.kind === "meta" ? (
          <div
            key={i}
            data-row={line.kind}
            className={`col-span-full ${TEXT} ${toneOf(line.kind)}`}
          >
            {line.text}
          </div>
        ) : (
          <div key={i} data-row={line.kind} className="contents">
            <span className={NUMBER}>{line.oldNo ?? ""}</span>
            <span className={NUMBER}>{line.newNo ?? ""}</span>
            <span className={`${TEXT} ${toneOf(line.kind)}`}>
              {prefixOf(line.kind) + line.text}
            </span>
          </div>
        ),
      )}
      {diff.length > MAX_DIFF_ROWS && (
        <div
          data-row="truncated"
          className={`col-span-full text-ink-dim ${TEXT}`}
        >
          diff truncated
        </div>
      )}
    </div>
  );
}

function PlainRows({ code, startLine }: { code: string; startLine: number }) {
  const lines = code.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const width = String(startLine + lines.length - 1).length + 1;
  return (
    <div
      className={GRID}
      style={{ gridTemplateColumns: `${width}ch minmax(0, 1fr)` }}
    >
      {lines.map((text, i) => (
        <div key={i} data-row="code" className="contents">
          <span className={NUMBER}>{startLine + i}</span>
          <span className={`${TEXT} text-ink-dim`}>{text}</span>
        </div>
      ))}
    </div>
  );
}

export default function CodeLines(props: Props) {
  if (props.diff) return <DiffRows diff={props.diff} />;
  return <PlainRows code={props.code} startLine={props.startLine ?? 1} />;
}
