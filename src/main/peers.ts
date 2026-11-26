export type PeerAgent = "claude" | "antigravity";

export interface PeerFinish {
  message: string;
  ended: "finished" | "question" | "failed";
  error?: string;
}

export interface PeersDeps {
  launch(
    parentKey: string,
    agent: PeerAgent,
    label: string,
  ): Promise<{ ok: true; key: string } | { ok: false; error: string }>;
  send(key: string, prompt: string): Promise<boolean>;
  close(key: string): Promise<void>;
}

export type PeerWaitResult = PeerFinish | { timeout: true } | { error: string };

const WAIT_MIN_S = 1;
const WAIT_MAX_S = 600;

interface PeerEntry {
  parent: string;
  finish: PeerFinish | null;
  release: ((result: PeerWaitResult) => void) | null;
}

export function createPeers(deps: PeersDeps) {
  const peers = new Map<string, PeerEntry>();

  const owned = (parentKey: string, peer: string): PeerEntry | null => {
    const entry = peers.get(peer);
    return entry && entry.parent === parentKey ? entry : null;
  };

  async function drop(key: string): Promise<void> {
    const entry = peers.get(key);
    peers.delete(key);
    entry?.release?.({ timeout: true });
    await deps.close(key);
  }

  return {
    async open(
      parentKey: string,
      agent: PeerAgent,
      label: string,
      prompt: string,
    ): Promise<{ ok: true; peer: string } | { ok: false; error: string }> {
      if (peers.has(parentKey)) {
        return { ok: false, error: "A review peer cannot open peers." };
      }
      const launched = await deps.launch(parentKey, agent, label);
      if (!launched.ok) return launched;
      // registered before the prompt goes out, so a fast finish is kept
      peers.set(launched.key, {
        parent: parentKey,
        finish: null,
        release: null,
      });
      if (!(await deps.send(launched.key, prompt))) {
        await drop(launched.key);
        return { ok: false, error: "The peer did not take the prompt." };
      }
      return { ok: true, peer: launched.key };
    },

    wait(
      parentKey: string,
      peer: string,
      timeoutSeconds: number,
      signal?: AbortSignal,
    ): Promise<PeerWaitResult> {
      const entry = owned(parentKey, peer);
      if (!entry) return Promise.resolve({ error: "No such peer." });
      if (entry.finish) {
        const finish = entry.finish;
        entry.finish = null;
        return Promise.resolve(finish);
      }
      const secs = Math.min(
        Math.max(Number(timeoutSeconds) || WAIT_MAX_S, WAIT_MIN_S),
        WAIT_MAX_S,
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

    async close(
      parentKey: string,
      peer: string,
    ): Promise<{ ok: boolean; error?: string }> {
      if (!owned(parentKey, peer)) return { ok: false, error: "No such peer." };
      await drop(peer);
      return { ok: true };
    },

    isPeer(key: string): boolean {
      return peers.has(key);
    },

    finished(peerKey: string, finish: PeerFinish): boolean {
      const entry = peers.get(peerKey);
      if (!entry) return false;
      if (entry.release) entry.release(finish);
      else entry.finish = finish;
      return true;
    },

    async parentGone(parentKey: string): Promise<void> {
      const mine = [...peers].filter(([, e]) => e.parent === parentKey);
      await Promise.all(mine.map(([key]) => drop(key)));
    },
  };
}
