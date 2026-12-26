import type { AskPrompt } from "../../main/ask-mapper";
import { docKindOf, notePathOf, type AskDocs, type DocKind } from "./ask-doc";

export interface AskDocStore {
  /** a different session id under the key forgets its docs; an empty id is ignored */
  session(key: string, sessionId: string): void;
  /** a spec or plan the session wrote */
  wrote(key: string, kind: DocKind, id: string): void;
  /** takes a prompt's named, newest and release-note files */
  asked(p: AskPrompt): void;
  /** the session's docs, a known file before a newest guess */
  of(key: string): AskDocs;
}

/** The documents each session's questions can preview, by session key. */
export function createAskDocStore(): AskDocStore {
  // files the session wrote or its questions named
  const known = new Map<string, AskDocs>();
  // newest-on-disk guesses, held apart so that a later guess can replace them
  const guesses = new Map<string, AskDocs>();
  const sessions = new Map<string, string>();

  const session = (key: string, sessionId: string) => {
    if (!sessionId || sessions.get(key) === sessionId) return;
    sessions.set(key, sessionId);
    known.delete(key);
    guesses.delete(key);
  };

  return {
    session,
    wrote(key, kind, id) {
      known.set(key, { ...known.get(key), [kind]: id });
    },
    asked(p) {
      // a question can arrive before the session's first tool event, which
      // must not then forget what the question brought
      session(p.sessionKey, p.sessionId);
      // the app's own prompts carry no session id, and a clear asks nothing
      if (!p.sessionId || p.questions.length === 0) return;
      const docs: AskDocs = { ...known.get(p.sessionKey), ...p.namedDocs };
      // the release note is a temp file outside the repo, so its path comes
      // from the question text, not from a Write event
      for (const q of p.questions) {
        if (docKindOf(q.header) !== "release") continue;
        const release = notePathOf(q.question);
        // a gate that names no file must not offer the previous note
        if (release) docs.release = release;
        else delete docs.release;
      }
      known.set(p.sessionKey, docs);
      guesses.set(p.sessionKey, { ...p.newestDocs });
    },
    of(key) {
      return { ...guesses.get(key), ...known.get(key) };
    },
  };
}
