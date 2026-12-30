import type { AskPrompt } from "../../main/ask-mapper";
import { answerKeys } from "../ui/AskPanel";
import { restoredReply } from "../ui/restored-reply";

export type GateAnswer = { option: number } | { note: string };

const cleanNote = (note: string): string =>
  note.replace(/[\r\n]+/g, " ").trim();

export function gateWrites(prompt: AskPrompt, answer: GateAnswer): string[] {
  const [q] = prompt.questions;
  if (prompt.restored === "tool") {
    const reply =
      "option" in answer
        ? q.options[answer.option].label
        : cleanNote(answer.note);
    return [restoredReply(prompt.questions, [reply])];
  }
  // The extra row is Claude Code's own "Type something" row.
  const rows = q.options.length + 1;
  if ("option" in answer) return [answerKeys(answer.option, rows), "\r"];
  return [answerKeys(q.options.length, rows), cleanNote(answer.note), "\r"];
}
