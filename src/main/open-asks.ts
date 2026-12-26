import type { AskPrompt } from "./ask-mapper";
import { TRUST_HEADER } from "../shared/trust-header";

export type SavedAsks = Record<string, AskPrompt>;

export interface OpenAsks {
  asked(p: AskPrompt): void;
  refined(p: AskPrompt): void;
  cleared(p: AskPrompt): void;
  ended(key: string): void;
  escaped(key: string): void;
  retain(keep: (key: string, p: AskPrompt) => boolean): void;
  get(key: string): AskPrompt | undefined;
  isRestored(key: string): boolean;
}

// Restored questions are answered through the terminal after restart, never via
// a live hook reply, so the transient `offered` flag must not be persisted.
function withoutOffered(p: AskPrompt): AskPrompt {
  if (!("offered" in p)) return p;
  const copy: AskPrompt = { ...p };
  delete copy.offered;
  return copy;
}

const isKeepable = (p: AskPrompt): boolean =>
  p.questions.length > 0 &&
  p.source !== "confirm" &&
  (p.fromApp === true || p.source === "text") &&
  !p.questions.some((q) => q.header === TRUST_HEADER);

/** Tracks each session's open question across restarts and reports every
 * change as a plain record suitable for synchronous disk persistence. */
export function createOpenAsks(
  initial: SavedAsks,
  onChange: (all: SavedAsks) => void,
): OpenAsks {
  const map = new Map<string, AskPrompt>(Object.entries(initial));
  const restored = new Set<string>(map.keys());

  const emit = (): void => {
    onChange(Object.fromEntries(map));
  };

  return {
    asked(p) {
      if (!isKeepable(p)) return;
      map.set(p.sessionKey, withoutOffered(p));
      restored.delete(p.sessionKey);
      emit();
    },

    refined(p) {
      if (p.questions.length === 0) return;
      const cur = map.get(p.sessionKey);
      if (!cur || cur.ts !== p.ts) return;
      map.set(p.sessionKey, withoutOffered(p));
      emit();
    },

    cleared(p) {
      const cur = map.get(p.sessionKey);
      if (!cur) return;
      if (!p.sessionId || p.sessionId !== cur.sessionId) return;
      // A live tool question is only cleared by its own PostToolUse, never by a
      // text-question Stop clear; a restored tool question has no live hook.
      if (
        p.source === "text" &&
        cur.source !== "text" &&
        !restored.has(p.sessionKey)
      ) {
        return;
      }
      map.delete(p.sessionKey);
      restored.delete(p.sessionKey);
      emit();
    },

    ended(key) {
      if (!map.delete(key)) return;
      restored.delete(key);
      emit();
    },

    escaped(key) {
      const cur = map.get(key);
      if (!cur) return;
      // Escape cancels an active tool prompt or a restored prompt, not a live
      // plain-text question waiting at the normal input prompt.
      if (cur.source === "text" && !restored.has(key)) return;
      map.delete(key);
      restored.delete(key);
      emit();
    },

    retain(keep) {
      let changed = false;
      for (const [key, prompt] of map) {
        if (!keep(key, prompt)) {
          map.delete(key);
          restored.delete(key);
          changed = true;
        }
      }
      if (changed) emit();
    },

    get(key) {
      return map.get(key);
    },

    isRestored(key) {
      return restored.has(key);
    },
  };
}
