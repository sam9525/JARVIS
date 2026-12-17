export type PeerAgent = "claude" | "codex" | "antigravity";

/** A review reads and answers; a build writes on its own branch. */
export type PeerRole = "review" | "build";

export interface PeerFinish {
  message: string;
  ended: "finished" | "question" | "failed";
  error?: string;
  /** a build peer's branch and its head commit when it finished */
  branch?: string;
  head?: string;
}

export interface PeersDeps {
  launch(
    parentKey: string,
    agent: PeerAgent,
    label: string,
    role: PeerRole,
  ): Promise<{ ok: true; key: string } | { ok: false; error: string }>;
  send(key: string, prompt: string): Promise<boolean>;
  /** Closes the tab; a string names what the close kept and why. */
  close(key: string): Promise<string | void>;
}

export type PeerWaitResult = PeerFinish | { timeout: true } | { error: string };

const WAIT_MIN_S = 1;
// a build edits, tests and commits, so it may take far longer than a review
const WAIT_MAX_S: Record<PeerRole, number> = { review: 600, build: 1800 };
const DROPPED_MEMORY_MS = 60_000;

interface PeerEntry {
  parent: string;
  role: PeerRole;
  finish: PeerFinish | null;
  release: ((result: PeerWaitResult) => void) | null;
  // the tab is gone; the entry stays only until its finish is read
  closed?: boolean;
}

export function createPeers(deps: PeersDeps) {
  const peers = new Map<string, PeerEntry>();
  // bumped by parentGone, so an open that started earlier can tell its parent left
  const parentEpoch = new Map<string, number>();
  // a dying peer's PTY can still report a Stop after its close; that finish
  // must be swallowed here, not handed to the main agent
  const dropped = new Map<string, number>();
  // a peer whose tab ended on its own, so a later close can still end the tab
  const gone = new Map<string, { parent: string; at: number }>();

  const owned = (parentKey: string, peer: string): PeerEntry | null => {
    const entry = peers.get(peer);
    return entry && entry.parent === parentKey ? entry : null;
  };

  type Dropped = { ok: true; kept?: string } | { ok: false; error: string };

  async function drop(key: string): Promise<Dropped> {
    const entry = peers.get(key);
    peers.delete(key);
    dropped.set(key, Date.now());
    entry?.release?.({ error: "closed" });
    try {
      const kept = await deps.close(key);
      return kept ? { ok: true, kept } : { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    async open(
      parentKey: string,
      agent: PeerAgent,
      label: string,
      prompt: string,
      role: PeerRole = "review",
    ): Promise<{ ok: true; peer: string } | { ok: false; error: string }> {
      if (peers.has(parentKey)) {
        return { ok: false, error: "A peer cannot open peers." };
      }
      const epoch = parentEpoch.get(parentKey) ?? 0;
      const parentLeft = () => (parentEpoch.get(parentKey) ?? 0) !== epoch;
      const launched = await deps.launch(parentKey, agent, label, role);
      if (!launched.ok) return launched;
      dropped.delete(launched.key);
      if (parentLeft()) {
        await drop(launched.key);
        return { ok: false, error: "parent closed" };
      }
      // registered before the prompt goes out, so a fast finish is kept
      peers.set(launched.key, {
        parent: parentKey,
        role,
        finish: null,
        release: null,
      });
      let sent = false;
      try {
        sent = await deps.send(launched.key, prompt);
      } catch {
        sent = false;
      }
      if (parentLeft()) {
        await drop(launched.key);
        return { ok: false, error: "parent closed" };
      }
      if (!sent) {
        await drop(launched.key);
        return { ok: false, error: "The peer did not take the prompt." };
      }
      return { ok: true, peer: launched.key };
    },

    wait(
      parentKey: string,
      peer: string,
      timeoutSeconds: number | undefined,
      signal?: AbortSignal,
    ): Promise<PeerWaitResult> {
      const entry = owned(parentKey, peer);
      if (!entry) return Promise.resolve({ error: "No such peer." });
      if (entry.finish) {
        const finish = entry.finish;
        entry.finish = null;
        if (entry.closed) peers.delete(peer);
        return Promise.resolve(finish);
      }
      const max = WAIT_MAX_S[entry.role];
      const secs = Math.min(
        Math.max(Number(timeoutSeconds) || max, WAIT_MIN_S),
        max,
      );
      return new Promise<PeerWaitResult>((resolve) => {
        if (signal?.aborted) return resolve({ timeout: true });
        // a second wait on the same peer replaces the first, which gives up
        entry.release?.({ timeout: true });
        const settle = (result: PeerWaitResult) => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", giveUp);
          if (entry.release === settle) entry.release = null;
          resolve(result);
        };
        const giveUp = () => settle({ timeout: true });
        const timer = setTimeout(giveUp, secs * 1000);
        signal?.addEventListener("abort", giveUp, { once: true });
        entry.release = settle;
      });
    },

    async close(parentKey: string, peer: string): Promise<Dropped> {
      const exited = gone.get(peer);
      if (!owned(parentKey, peer) && exited?.parent === parentKey) {
        gone.delete(peer);
        if (Date.now() - exited.at < DROPPED_MEMORY_MS) return drop(peer);
      }
      if (!owned(parentKey, peer)) return { ok: false, error: "No such peer." };
      return drop(peer);
    },

    isPeer(key: string): boolean {
      return peers.has(key);
    },

    finished(peerKey: string, finish: PeerFinish): boolean {
      const entry = peers.get(peerKey);
      if (!entry) {
        const at = dropped.get(peerKey);
        if (at === undefined) return false;
        if (Date.now() - at < DROPPED_MEMORY_MS) return true;
        dropped.delete(peerKey);
        return false;
      }
      if (entry.release) entry.release(finish);
      // one review, one result: the first unread finish stays until taken
      else if (!entry.finish) entry.finish = finish;
      return true;
    },

    /** The peer's tab closed or exited on its own: a parked wait gets
     * `failure` at once; otherwise the first unread finish (or `failure`)
     * waits for one read, then the peer is forgotten. */
    peerGone(peerKey: string, failure: PeerFinish): void {
      const entry = peers.get(peerKey);
      if (!entry) return;
      dropped.set(peerKey, Date.now());
      gone.set(peerKey, { parent: entry.parent, at: Date.now() });
      if (entry.release) {
        entry.release(failure);
        peers.delete(peerKey);
        return;
      }
      if (!entry.finish) entry.finish = failure;
      entry.closed = true;
    },

    async parentGone(parentKey: string): Promise<void> {
      parentEpoch.set(parentKey, (parentEpoch.get(parentKey) ?? 0) + 1);
      const mine = [...peers].filter(([, e]) => e.parent === parentKey);
      await Promise.allSettled(mine.map(([key]) => drop(key)));
    },
  };
}
