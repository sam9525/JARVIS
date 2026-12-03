import React, { useRef, useState } from "react";
import { Marked } from "marked";
import type { AskPrompt } from "../../main/ask-mapper";
import { LBL_CY, LBL_DIM } from "./hud";
import { docKindOf, type DocKind } from "./ask-doc";
import { useContentHeight } from "./use-content-height";

/** What became of a plain-text reply: written, refused for a draft in the
 *  composer, or nowhere to write it. */
export type ReplyResult = "sent" | "draft" | "no-terminal";

type AskPanelProps = {
  prompt: AskPrompt;
  workspaceName: string;
  /** separate PTY writes, in order: a chunk arriving whole reads as a paste,
   *  so the keystrokes, any typed text and each Enter must not be merged */
  onAnswer: (writes: string[]) => void | Promise<boolean | ReplyResult>;
  /** opens a file node in the preview; never answers the question */
  onOpenDoc?: (id: string, kind: DocKind) => void;
  /** the height the content takes at its natural size, for a panel that fits it */
  onContentHeight?: (px: number) => void;
};

/**
 * Up to the top, then down to the option. The ups are what make the sequence
 * safe: the panel cannot see where the TUI's cursor sits, and a picker the
 * user already arrowed around in is not on option 0. A list that clamps at
 * the top lands on it; a list that wraps returns to where it was, which is
 * the position the downs alone would have assumed anyway.
 */
export function answerKeys(index: number, options: number): string {
  return "\x1b[A".repeat(options) + "\x1b[B".repeat(index);
}

/** The question to show, from questions keyed by session key: this screen's
 *  own session first, else the newest open one in the fleet — a question must
 *  not hide behind the current view. `exclude` names a session whose question
 *  is already shown inline elsewhere. */
export function pickAsk(
  asks: Map<string, AskPrompt>,
  ownKey: string | undefined,
  exclude?: string,
): AskPrompt | undefined {
  // a plain-text question is read off a reply, so any AskUserQuestion
  // outranks it, even over the viewer's own session
  const open = [...asks.values()].filter((a) => a.sessionKey !== exclude);
  const pickFrom = (group: AskPrompt[]) =>
    group.find((a) => a.sessionKey === ownKey) ??
    group.sort((a, b) => b.ts - a.ts)[0];
  return pickFrom(open.filter((a) => a.source !== "text")) ?? pickFrom(open);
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
  onOpenDoc,
  onContentHeight,
}: AskPanelProps) {
  // the panel's own index: the TUI moves to the next question as soon as one
  // is answered, and no event arrives until the whole tool completes
  const [index, setIndex] = useState(0);
  const [sent, setSent] = useState(false);
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<ReplyResult | null>(null);
  // a second click or Enter while the draft check is pending must not type
  // the reply twice
  const replying = useRef(false);
  const q = prompt.questions[Math.min(index, prompt.questions.length - 1)];
  // multi-select needs a toggle key this design cannot verify, and a wrong
  // guess submits a partial answer
  const textMode = prompt.source === "text";
  const readOnly =
    !textMode &&
    (q.multiSelect ||
      q.options.some((o) => o.label.trim().toLowerCase() === OTHER));
  const inert = readOnly || (textMode && sent);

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
  const sendReply = async (text: string) => {
    if (replying.current || sent) return;
    replying.current = true;
    const accepted = await Promise.resolve(onAnswer([text, "\r"])).finally(
      () => {
        replying.current = false;
      },
    );
    if (accepted === "draft" || accepted === "no-terminal") {
      setRefused(accepted);
      return;
    }
    setRefused(null);
    setTyped("");
    setSent(true);
  };

  const send = (writes: string[]) => {
    onAnswer([...writes, "\r", ...submit]);
    setTyped("");
    setSent(true);
    if (!last) {
      setIndex(index + 1);
      setSent(false);
    }
  };
  const docKind = docKindOf(q.header);
  const docNodeId = docKind ? prompt.docs?.[docKind] : undefined;
  const answer = (i: number) => {
    const { keys } = q.options[i];
    if (textMode) void sendReply(q.options[i].reply ?? q.options[i].label);
    else if (keys !== undefined) {
      onAnswer([keys]);
      setSent(true);
    } else send([answerKeys(i, rows)]);
  };
  const answerTyped = () => {
    const text = typed.replace(/[\r\n]+/g, " ").trim();
    if (!text) return;
    if (textMode) void sendReply(text);
    else send([answerKeys(q.options.length, rows), text]);
  };

  const rootRef = useRef<HTMLDivElement>(null);
  useContentHeight(rootRef, onContentHeight, [
    prompt,
    index,
    sent,
    refused,
    typed === "",
  ]);

  return (
    <div
      ref={rootRef}
      className="flex h-full flex-col gap-3 overflow-y-auto p-4"
    >
      <div className={LBL_DIM}>{q.header || workspaceName}</div>
      <div
        data-testid="ask-question"
        className={
          "m-0 text-[14px] leading-snug text-ink [&_code]:text-accent-soft" +
          (docKind === "release" ? " whitespace-pre-wrap" : "")
        }
        dangerouslySetInnerHTML={{ __html: inlineHtml(q.question) }}
      />
      <div className="flex flex-col gap-1.5">
        {q.options.map((o, i) => (
          <div
            key={o.label + i}
            data-testid={`ask-option-${i}`}
            title={o.description || o.label}
            onClick={inert ? undefined : () => answer(i)}
            className={
              "border border-edge px-3 py-2 " +
              (inert
                ? ""
                : "cursor-pointer transition-colors hover:border-accent")
            }
          >
            <div
              className="text-[13px] text-ink [&_code]:text-accent-soft"
              dangerouslySetInnerHTML={{ __html: inlineHtml(o.label) }}
            />
            {o.description && (
              <div
                className="mt-0.5 text-[11px] text-ink-dim [&_code]:text-accent-soft"
                dangerouslySetInnerHTML={{ __html: inlineHtml(o.description) }}
              />
            )}
          </div>
        ))}
      </div>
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
        <input
          data-testid="ask-typed"
          value={typed}
          placeholder="Type something."
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !inert) answerTyped();
          }}
          className="border border-edge bg-transparent px-3 py-2 text-[13px] text-ink outline-none focus:border-accent"
        />
      )}
      <div
        data-testid="ask-foot"
        className={
          LBL_DIM +
          " mt-auto flex justify-between gap-3 border-t border-edge pt-2"
        }
      >
        <span>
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
