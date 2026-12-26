import React, { useRef, useState } from "react";
import { Marked } from "marked";
import type { AskPrompt } from "../../main/ask-mapper";
import { LBL_CY, LBL_DIM } from "./hud";
import { docKindOf, type DocKind } from "./ask-doc";
import { findingLine } from "../../shared/finding-line";
import { useContentHeight } from "./use-content-height";
import type { AskQuestion } from "../../main/ask-mapper";
import {
  REVIEW_FIX_NONE,
  isRecommendedLabel,
  isReviewHeader,
} from "../../shared/review-header";
import { restoredReply } from "./restored-reply";

/** What became of a plain-text reply: written, refused for a draft in the
 *  composer, nowhere to write it, or written without a confirmed Enter. */
export type ReplyResult = "sent" | "draft" | "no-terminal" | "unsent";

type AskPanelProps = {
  prompt: AskPrompt;
  workspaceName: string;
  /** separate PTY writes, in order: a chunk arriving whole reads as a paste,
   *  so the keystrokes, any typed text and each Enter must not be merged */
  onAnswer: (writes: string[]) => void | Promise<boolean | ReplyResult>;
  /** ends the question without answering it; shown only for an aside */
  onSkip?: () => void;
  /** opens a file node in the preview; never answers the question */
  onOpenDoc?: (id: string, kind: DocKind, line?: number) => void;
  /** the height the content takes at its natural size, for a panel that fits it */
  onContentHeight?: (px: number) => void;
};

/**
 * Ups, then downs to the option. It counts from option 0, so the TUI's cursor
 * must start there: Up wraps on Claude Code 2.1.346, so the ups do not find
 * the top. A page the panel revisits is homed first (see the homing branch).
 */
export function answerKeys(index: number, options: number): string {
  return "\x1b[A".repeat(options) + "\x1b[B".repeat(index);
}

/**
 * The PTY writes for one multi-select answer, one key per entry, for the
 * Claude Code picker, verified on 2.1.341. Rows are the options, then "Type something
 * else", then "Next" (or "Submit" on a lone question). Down clamps on the
 * last row and Up on the first wraps to "Type something else", so the walk
 * homes by going to the bottom and exactly back up to the first option.
 * Space toggles an option, but on "Type something else" it ticks the row and
 * becomes its text; printable keys go into that row from anywhere, so typed
 * text needs no Space. Enter on "Next" or "Submit" submits the question.
 */
export function multiSelectKeys(
  ticked: number[],
  options: number,
  typed?: string,
): string[] {
  const down = "\x1b[B";
  const next = options + 1;
  const keys: string[] = [
    ...Array<string>(options + 3).fill(down),
    ...Array<string>(next).fill("\x1b[A"),
  ];
  let row = 0;
  for (const i of [...ticked].sort((a, b) => a - b)) {
    keys.push(...Array<string>(i - row).fill(down), " ");
    row = i;
  }
  if (typed) {
    keys.push(...Array<string>(options - row).fill(down), typed, down, "\r");
  } else keys.push(...Array<string>(next - row).fill(down), "\r");
  return keys;
}

/**
 * The PTY writes that move a single-select picker of several questions back
 * one question, verified on Claude Code 2.1.346; Up wraps there, so no count
 * of Ups finds the top; Down clamps on the "Type something else" row, so
 * `rows` Downs reach it from anywhere. One Up leaves it for the last option,
 * because Left on that row moves the text cursor instead of the question.
 * Left then shows the previous question with its cursor on the option it was
 * answered with, and the same bottom walk homes it to option 0, where
 * `answerKeys` counts from. Each key is its own write, and none is Enter.
 */
export function backKeys(rows: number, prevRows: number): string[] {
  const up = "\x1b[A";
  const down = "\x1b[B";
  return [
    ...Array<string>(rows).fill(down),
    up,
    "\x1b[D",
    ...Array<string>(prevRows).fill(down),
    ...Array<string>(prevRows - 1).fill(up),
  ];
}

/** The options a review page ticks for "Fix all recommended": the
 *  Recommended ones, else "Fix none"; null when neither exists. */
export function recommendedTicks(q: AskQuestion): number[] | null {
  const recommended = q.options.flatMap((o, i) =>
    isRecommendedLabel(o.label) ? [i] : [],
  );
  if (recommended.length > 0) return recommended;
  const none = q.options.findIndex((o) => o.label === REVIEW_FIX_NONE);
  return none >= 0 ? [none] : null;
}

/** How a page was answered; only a page answered by an option can be
 *  returned to, because only then is the TUI's cursor on an option row. */
type AnsweredBy = "option" | "typed" | "multi";

/** The question to show, from questions keyed by session key: the session
 *  already shown if it still has one, else the oldest by `ts` (Map order
 *  breaks ties). */
export function pickAsk(
  asks: Map<string, AskPrompt>,
  shownKey: string | null | undefined,
): AskPrompt | undefined {
  if (shownKey != null) {
    const shown = asks.get(shownKey);
    if (shown) return shown;
  }
  return [...asks.values()].sort((a, b) => a.ts - b.ts)[0];
}

// raw HTML in a question is shown as text, never parsed into the panel
const inlineMarked = new Marked({
  async: false,
  renderer: {
    html: ({ text }) =>
      text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;"),
  },
});

// inline markdown only (bold, code, links); a newline becomes a line break
function inlineHtml(text: string): string {
  return text
    .split("\n")
    .map((line) => inlineMarked.parseInline(line) as string)
    .join("<br>");
}

// Claude Code appends this itself, and it needs typed prose rather than a
// keystroke — so its presence makes the whole question read-only.
const OTHER = "other";

/**
 * The question, its options, and one standing hint. Clicking is the
 * convenience; showing the question is most of the value, which is why a
 * shape we cannot drive safely still renders in full.
 */
export default function AskPanel({
  prompt,
  workspaceName,
  onAnswer,
  onSkip,
  onOpenDoc,
  onContentHeight,
}: AskPanelProps) {
  // the panel's own index: the TUI moves to the next question as soon as one
  // is answered, and no event arrives until the whole tool completes
  const [index, setIndex] = useState(0);
  const [sent, setSent] = useState(false);
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<ReplyResult | null>(null);
  // the current question's ticked options; nothing is written until Send
  const [ticked, setTicked] = useState<Set<number>>(() => new Set());
  const [answeredBy, setAnsweredBy] = useState<AnsweredBy[]>([]);
  // a second click or Enter while the draft check is pending must not type
  // the reply twice
  const replying = useRef(false);
  // pages a Back stepped away from; backKeys leaves each one's TUI cursor on
  // its last option, answered or not
  const leftByBack = useRef<Set<number>>(new Set());
  // a restored tool question's answers so far, and each page's ticks for Back;
  // no render reads either, so they are not state
  const answers = useRef<string[]>([]);
  const pageTicks = useRef<Set<number>[]>([]);
  const q = prompt.questions[Math.min(index, prompt.questions.length - 1)];
  const textMode = prompt.source === "text";
  const collecting = prompt.restored === "tool";
  const multi = (!textMode || collecting) && q.multiSelect;
  const readOnly =
    !textMode && q.options.some((o) => o.label.trim().toLowerCase() === OTHER);
  // a sent multi-select answer locks its ticks: the keys are already typed
  const inert = readOnly || (textMode && sent) || (multi && sent);

  // Claude Code lists the options, then its own "Type something." input row.
  // A confirm has no such row, and its list wraps: one Up too many moves the
  // cursor off the option the downs count from.
  const confirm = prompt.source === "confirm";
  const rows = q.options.length + (confirm ? 0 : 1);
  const last = index >= prompt.questions.length - 1;
  // after the last of several questions the TUI shows a review screen whose
  // focused button is "Submit answers" — one more Enter confirms it
  const submit = last && prompt.questions.length > 1 ? ["\r"] : [];

  // a reply is typed into the composer, which refuses while the user has a
  // draft there; once one went through the panel stays inert until the
  // session's next prompt closes it, so a late click cannot type it again
  const sendReply = async (writes: string[]) => {
    if (replying.current || sent) return;
    replying.current = true;
    const accepted = await Promise.resolve(onAnswer(writes)).finally(() => {
      replying.current = false;
    });
    if (accepted === "draft" || accepted === "no-terminal") {
      setRefused(accepted);
      return;
    }
    setRefused(accepted === "unsent" ? accepted : null);
    setTyped("");
    setSent(true);
  };

  // a restored tool question has no live picker, so each page records its
  // answer locally and only the last page writes the combined prompt
  const collect = (pageAnswers: string[]) => {
    // the pending reply holds the answers as they were when it was sent
    if (replying.current) return;
    pageTicks.current[index] = ticked;
    const next = [...answers.current];
    pageAnswers.forEach((a, offset) => {
      next[index + offset] = a;
    });
    answers.current = next;
    const nextIndex = index + pageAnswers.length;
    if (nextIndex < prompt.questions.length) {
      setIndex(nextIndex);
      setTicked(new Set());
      setTyped("");
      setRefused(null);
      return;
    }
    void sendReply([restoredReply(prompt.questions, next)]);
  };

  const record = (how: AnsweredBy) =>
    setAnsweredBy((prev) => {
      const next = [...prev];
      next[index] = how;
      return next;
    });
  const advance = () => {
    setSent(true);
    if (!last) {
      setIndex(index + 1);
      setSent(false);
      setTicked(new Set());
    }
  };
  // a page answered before keeps the TUI's cursor on its old answer, and a
  // page a Back left keeps it on its last option; Up wraps, so the walk home
  // goes down to "Type something else" (where Down clamps) and back up to
  // option 0
  const homing =
    answeredBy[index] === undefined && !leftByBack.current.has(index)
      ? []
      : [
          ...Array<string>(rows).fill("\x1b[B"),
          ...Array<string>(rows - 1).fill("\x1b[A"),
        ];
  const send = (writes: string[]) => {
    onAnswer([...homing, ...writes, "\r", ...submit]);
    setTyped("");
    advance();
  };
  // a lone multi-select question submits on its "Submit" row; only the last
  // of several opens the review screen that needs the extra Enter
  const sendTicked = () => {
    const text = typed.replace(/[\r\n]+/g, " ").trim() || undefined;
    if (collecting) {
      const picked = [...ticked]
        .sort((a, b) => a - b)
        .map((i) => q.options[i].label);
      if (text) picked.push(text);
      collect([picked.length > 0 ? picked.join("; ") : "(none)"]);
      return;
    }
    record("multi");
    onAnswer([
      ...multiSelectKeys([...ticked], q.options.length, text),
      ...submit,
    ]);
    setTyped("");
    advance();
  };
  // every remaining page goes in one call: the app spaces writes apart only
  // inside a call, so separate calls would lose the gap between pages
  const remaining = prompt.questions.slice(index);
  const allTicks = remaining.map(recommendedTicks);
  const canFixAll =
    (!textMode || collecting) &&
    !readOnly &&
    remaining.every((r) => r.multiSelect && isReviewHeader(r.header)) &&
    allTicks.every((t) => t !== null);
  const fixAll = () => {
    if (collecting) {
      collect(
        remaining.map((r, i) =>
          (allTicks[i] as number[])
            .map((idx) => r.options[idx].label)
            .join("; "),
        ),
      );
      return;
    }
    onAnswer([
      ...remaining.flatMap((r, i) =>
        multiSelectKeys(allTicks[i] as number[], r.options.length),
      ),
      ...(prompt.questions.length > 1 ? ["\r"] : []),
    ]);
    setSent(true);
    setIndex(prompt.questions.length - 1);
  };
  const toggle = (i: number) => {
    const next = new Set(ticked);
    if (!next.delete(i)) next.add(i);
    setTicked(next);
  };
  const docKind = docKindOf(q.header);
  const docNodeId = docKind ? prompt.docs?.[docKind] : undefined;
  const answer = (i: number) => {
    const { keys } = q.options[i];
    if (collecting) collect([q.options[i].label]);
    else if (textMode)
      void sendReply([q.options[i].reply ?? q.options[i].label, "\r"]);
    else if (keys !== undefined) {
      onAnswer([keys]);
      setSent(true);
    } else {
      record("option");
      send([answerKeys(i, rows)]);
    }
  };
  const answerTyped = () => {
    const text = typed.replace(/[\r\n]+/g, " ").trim();
    if (!text) return;
    if (collecting) collect([text]);
    else if (textMode) void sendReply([text, "\r"]);
    else {
      record("typed");
      send([answerKeys(q.options.length, rows), text]);
    }
  };

  const canGoBack = collecting
    ? index > 0 && !sent
    : prompt.source === undefined &&
      prompt.questions.length > 1 &&
      index > 0 &&
      !(last && sent) &&
      !multi &&
      !readOnly &&
      answeredBy[index - 1] === "option";
  const goBack = () => {
    if (replying.current) return;
    if (!collecting) {
      const prev = prompt.questions[index - 1];
      onAnswer(backKeys(rows, prev.options.length + 1));
      leftByBack.current.add(index);
    }
    setIndex(index - 1);
    setSent(false);
    setTicked((collecting && pageTicks.current[index - 1]) || new Set());
    setTyped("");
    setRefused(null);
  };

  const rootRef = useRef<HTMLDivElement>(null);
  useContentHeight(rootRef, onContentHeight, [
    prompt,
    index,
    sent,
    refused,
    typed,
    ticked,
  ]);

  return (
    <div
      ref={rootRef}
      className="flex h-full flex-col gap-3 overflow-y-auto p-4"
    >
      <div className={LBL_DIM}>{q.header || workspaceName}</div>
      {prompt.summary && (
        <div
          data-testid="ask-summary"
          className="text-[11px] text-ink-dim [&_code]:text-accent-soft"
          dangerouslySetInnerHTML={{ __html: inlineHtml(prompt.summary) }}
        />
      )}
      <div
        data-testid="ask-question"
        className={
          "m-0 text-[14px] leading-snug text-ink [&_code]:text-accent-soft" +
          (docKind === "release" ? " whitespace-pre-wrap" : "")
        }
        dangerouslySetInnerHTML={{ __html: inlineHtml(q.question) }}
      />
      <div className="flex flex-col gap-1.5">
        {q.options.map((o, i) => {
          const tickable = multi && !readOnly;
          const on = tickable && ticked.has(i);
          const text = (
            <>
              <div
                className="text-[13px] text-ink [&_code]:text-accent-soft"
                dangerouslySetInnerHTML={{ __html: inlineHtml(o.label) }}
              />
              {o.description && (
                <div
                  className="mt-0.5 text-[11px] text-ink-dim [&_code]:text-accent-soft"
                  dangerouslySetInnerHTML={{
                    __html: inlineHtml(o.description),
                  }}
                />
              )}
            </>
          );
          const finding = o.description ? findingLine(o.description) : null;
          const findingDoc = finding ? prompt.docs?.[finding.kind] : undefined;
          const row = (
            <div
              key={o.label + i}
              data-testid={`ask-option-${i}`}
              title={o.description || o.label}
              role={tickable ? "checkbox" : undefined}
              aria-checked={tickable ? on : undefined}
              aria-disabled={tickable ? inert : undefined}
              onClick={
                inert ? undefined : () => (tickable ? toggle(i) : answer(i))
              }
              className={
                "border px-3 py-2 " +
                (on ? "border-accent/60 " : "border-edge ") +
                (tickable ? "flex items-start gap-2.5 " : "") +
                (inert
                  ? ""
                  : "cursor-pointer transition-colors hover:border-accent")
              }
            >
              {tickable ? (
                <>
                  <span
                    className={
                      "mt-0.5 grid size-3.5 flex-none place-items-center border text-[10px] leading-none text-accent " +
                      (on ? "border-accent bg-accent/15" : "border-edge")
                    }
                  >
                    {on ? "✓" : ""}
                  </span>
                  <div className="min-w-0">{text}</div>
                </>
              ) : (
                text
              )}
            </div>
          );
          if (!onOpenDoc || !finding || typeof findingDoc !== "string")
            return row;
          // beside the row, not in it: a click on the row ticks the option
          return (
            <div key={o.label + i} className="flex items-stretch gap-1.5">
              <div className="min-w-0 flex-1">{row}</div>
              <button
                type="button"
                data-testid={`ask-line-${i}`}
                title={`${finding.kind} line ${finding.line}`}
                onClick={() =>
                  onOpenDoc(findingDoc, finding.kind, finding.line)
                }
                className="flex-none cursor-pointer border border-dashed border-accent/45 px-2 text-[11px] text-accent-soft transition-colors hover:border-solid hover:border-accent"
              >
                Preview
              </button>
            </div>
          );
        })}
      </div>
      {multi && !readOnly && (
        <div className="flex justify-end gap-2">
          {canFixAll && !sent && (
            <button
              type="button"
              data-testid="ask-fix-all"
              onClick={fixAll}
              className="cursor-pointer rounded border border-accent px-2.5 py-0.5 text-[11.5px] text-accent"
            >
              Fix all recommended
            </button>
          )}
          <button
            type="button"
            data-testid="ask-send"
            disabled={sent}
            onClick={sendTicked}
            className="cursor-pointer rounded border border-accent px-2.5 py-0.5 text-[11.5px] text-accent disabled:cursor-default disabled:opacity-40"
          >
            Send
          </button>
        </div>
      )}
      {textMode && q.aside && onSkip && (
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="ask-skip"
            disabled={inert}
            onClick={onSkip}
            className="cursor-pointer rounded border border-accent px-2.5 py-0.5 text-[11.5px] text-accent disabled:cursor-default disabled:opacity-40"
          >
            Skip
          </button>
        </div>
      )}
      {onOpenDoc && docKind && typeof docNodeId === "string" && (
        <button
          type="button"
          data-testid="ask-doc"
          onClick={() => onOpenDoc(docNodeId, docKind)}
          className="flex cursor-pointer items-center justify-between gap-3 border border-dashed border-accent/45 bg-transparent px-3 py-2 text-left transition-colors hover:border-solid hover:border-accent focus-visible:border-solid focus-visible:border-accent"
        >
          <span className="min-w-0">
            <span className="block text-[13px] text-accent-soft">
              {`Preview the ${docKind === "release" ? "release note" : docKind}`}
            </span>
            <span className="mt-0.5 block break-all text-[11px] text-ink-dim">
              {docNodeId}
            </span>
          </span>
          <span className={LBL_CY}>open ›</span>
        </button>
      )}
      {!readOnly && !confirm && (
        <textarea
          rows={1}
          data-testid="ask-typed"
          value={typed}
          placeholder="Type something."
          onChange={(e) => setTyped(e.target.value)}
          disabled={inert}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent?.isComposing) return;
            e.preventDefault?.();
            if (inert) return;
            if (multi) sendTicked();
            else answerTyped();
          }}
          className="w-full shrink-0 [field-sizing:content] resize-none max-h-40 border border-edge bg-transparent px-3 py-2 text-[13px] text-ink outline-none focus:border-accent"
        />
      )}
      <div
        data-testid="ask-foot"
        className={
          LBL_DIM +
          " mt-auto flex justify-between gap-3 border-t border-edge pt-2"
        }
      >
        <span className="flex items-center gap-2">
          {canGoBack && (
            <button
              type="button"
              data-testid="ask-back"
              onClick={goBack}
              className="cursor-pointer rounded border border-accent px-2.5 py-0.5 text-[11.5px] text-accent"
            >
              Back
            </button>
          )}
          {prompt.questions.length > 1
            ? `Question ${index + 1} of ${prompt.questions.length}`
            : ""}
        </span>
        {/* the standing hint is not decoration: it is what makes a
            mis-driven TUI recoverable */}
        <span className={refused ? "text-warm" : undefined}>
          {refused
            ? refused === "draft"
              ? "clear the draft first, or answer in the terminal"
              : refused === "unsent"
                ? "not sent — press Enter in the terminal"
                : "no terminal is open for this session"
            : readOnly
              ? "answer this one in the terminal"
              : sent
                ? "sent — waiting for Claude"
                : "or answer in the terminal"}
        </span>
      </div>
    </div>
  );
}
