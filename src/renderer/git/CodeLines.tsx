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

function gutterWidth(largest: number): string {
  return `${String(largest).length + 1}ch`;
}

function TruncatedRow({ label }: { label: string }) {
  return (
    <div data-row="truncated" className={`col-span-full text-ink-dim ${TEXT}`}>
      {label}
    </div>
  );
}

function DiffRows({ diff }: { diff: DiffLine[] }) {
  const shown = diff.slice(0, MAX_DIFF_ROWS);
  const largest = shown.reduce(
    (max, l) => Math.max(max, l.oldNo ?? 0, l.newNo ?? 0),
    1,
  );
  const gutter = gutterWidth(largest);
  return (
    <div
      className={GRID}
      style={{ gridTemplateColumns: `${gutter} ${gutter} minmax(0, 1fr)` }}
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
            <span aria-hidden="true" className={NUMBER}>
              {line.oldNo ?? ""}
            </span>
            <span aria-hidden="true" className={NUMBER}>
              {line.newNo ?? ""}
            </span>
            <span className={`${TEXT} ${toneOf(line.kind)}`}>
              {prefixOf(line.kind) + line.text}
            </span>
          </div>
        ),
      )}
      {diff.length > MAX_DIFF_ROWS && <TruncatedRow label="diff truncated" />}
    </div>
  );
}

function PlainRows({ code, startLine }: { code: string; startLine: number }) {
  const all = code.split("\n").map((l) => l.replace(/\r$/, ""));
  if (all.length > 1 && all[all.length - 1] === "") all.pop();
  const lines = all.slice(0, MAX_DIFF_ROWS);
  const width = gutterWidth(startLine + lines.length - 1);
  return (
    <div
      className={GRID}
      style={{ gridTemplateColumns: `${width} minmax(0, 1fr)` }}
    >
      {lines.map((text, i) => (
        <div key={i} data-row="code" className="contents">
          <span aria-hidden="true" className={NUMBER}>
            {startLine + i}
          </span>
          <span className={`${TEXT} text-ink-dim`}>{text}</span>
        </div>
      ))}
      {all.length > MAX_DIFF_ROWS && <TruncatedRow label="code truncated" />}
    </div>
  );
}

export default function CodeLines(props: Props) {
  if (props.diff) return <DiffRows diff={props.diff} />;
  return <PlainRows code={props.code} startLine={props.startLine ?? 1} />;
}
