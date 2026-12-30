import React, { useRef, useState } from "react";
import type { AskPrompt } from "../../main/ask-mapper";
import type { ReplyResult } from "../ui/AskPanel";
import { gateWrites, type GateAnswer } from "./gate-writes";

type Outcome = "idle" | "sent" | "draft" | "no-terminal" | "unsent";

const BUTTON_CLS =
  "cursor-pointer rounded border border-accent px-3 py-1.5 text-[12.5px] text-accent disabled:cursor-default disabled:opacity-40";

const FOOT_TEXT: Record<Outcome, string> = {
  idle: "or answer in the terminal",
  sent: "sent, waiting for Claude",
  draft: "clear the draft first, or answer in the terminal",
  "no-terminal": "no terminal is open for this session",
  unsent: "not sent — press Enter in the terminal",
};

export default function ReviewAnswer({
  prompt,
  onAnswer,
}: {
  prompt: AskPrompt;
  onAnswer(writes: string[]): Promise<boolean | ReplyResult>;
}): React.ReactElement {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>("idle");
  // Blocks a second click before state updates flush from the first.
  const lockedRef = useRef(false);

  const locked = outcome === "sent" || outcome === "unsent";
  const disabled = busy || locked;
  const blank = !note.trim();
  const options = prompt.questions[0]?.options ?? [];

  const send = async (answer: GateAnswer) => {
    if (lockedRef.current) return;
    lockedRef.current = true;
    setBusy(true);

    let result: boolean | ReplyResult;
    try {
      result = await onAnswer(gateWrites(prompt, answer));
    } catch {
      result = false;
    }

    if (result === true || result === "sent") {
      setOutcome("sent");
      setBusy(false);
      return;
    }
    if (result === "unsent") {
      setOutcome("unsent");
      setBusy(false);
      return;
    }

    lockedRef.current = false;
    setOutcome(result === "draft" ? "draft" : "no-terminal");
    setBusy(false);
  };

  const sendNote = () => {
    if (blank) return;
    void send({ note });
  };

  const warn =
    outcome === "no-terminal" || outcome === "draft" || outcome === "unsent";

  return (
    <div className="border-t border-accent/20 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {options.map((o, i) => (
          <button
            key={o.label + i}
            type="button"
            data-testid={`review-option-${i}`}
            disabled={disabled}
            onClick={() => void send({ option: i })}
            className={BUTTON_CLS}
          >
            {o.label}
          </button>
        ))}
        <span aria-hidden="true" className="h-5 w-px shrink-0 bg-edge" />
        <input
          type="text"
          data-testid="review-note"
          aria-label="What is wrong"
          placeholder="What is wrong? The build fixes it and asks again."
          value={note}
          disabled={disabled}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent?.isComposing) return;
            e.preventDefault();
            sendNote();
          }}
          className="min-w-[180px] flex-1 border border-edge bg-transparent px-2.5 py-1.5 text-[13px] text-ink focus:border-accent focus:outline-none"
        />
        <button
          type="button"
          data-testid="review-send-back"
          disabled={disabled || blank}
          onClick={sendNote}
          className={BUTTON_CLS}
        >
          Send back
        </button>
      </div>
      <div
        data-testid="review-answer-foot"
        className={`mt-2 text-[12px] ${warn ? "text-warm" : "text-ink-muted"}`}
      >
        {FOOT_TEXT[outcome]}
      </div>
    </div>
  );
}
