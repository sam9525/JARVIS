// Microsoft's Edge read-aloud voice: the tier between ElevenLabs and the OS
// voice, because it has no quota to spend. Pure over an injected client, so
// tests need no network. Answers null for every failure, like tts.ts.

/** The one voice this tier speaks with. A fallback needs a voice, not a menu. */
export const EDGE_VOICE = "en-US-AvaMultilingualNeural";
// MP3, because the renderer wraps the bytes as audio/mpeg.
const FORMAT = "audio-24khz-48kbitrate-mono-mp3";
// Edge sends audio at about real time, so a long sentence is still arriving
// after 8 s. The cap is on silence: a socket that sends nothing for this long
// is dead, however long the sentence.
const IDLE_MS = 8000;
// A healthy Edge request starts audio within about a second, so a socket still
// quiet after 3 s is likely stalled; a hedge races it instead of waiting out
// IDLE_MS.
const HEDGE_MS = 3000;
// Bounds how many sockets a part may open, so a dead network gives up in 14 s.
const MAX_TRIES = 3;
// Eight sentences take about 4.8 s over 2 sockets, 2.4 s over 4 and 1.5 s
// over 8. 4 keeps a 500-char line under 3 s without a socket per sentence.
const PARALLEL = 4;

// A stop counts only before a space or the end, so "2.1.1" stays whole.
const sentences = (text: string): string[] =>
  (text.match(/[\s\S]*?[.!?]+(?=\s|$)|[\s\S]+$/g) ?? [])
    .map((s) => s.trim())
    .filter(Boolean);

/** The longest text one Edge request carries. */
export const MAX_CHUNK_CHARS = 100;

// Index just past the last pause mark that fits in a chunk, or -1. A mark
// counts only before a space, so "1,000" stays whole; a hyphen counts only
// after a space too, so "well-known" does too. Index 0 never counts, so a
// leading dash is not sent alone.
function lastPauseEnd(text: string): number {
  for (let i = MAX_CHUNK_CHARS - 1; i >= 1; i--) {
    const mark = text[i];
    if (text[i + 1] !== " ") continue;
    if (mark === "," || mark === ";" || mark === ":") return i + 1;
    if (mark === "—" || mark === "–") return i + 1;
    if (mark === "-" && text[i - 1] === " ") return i + 1;
  }
  return -1;
}

/** Sentences, with any over MAX_CHUNK_CHARS cut at a pause mark, else at a
 * space; a single word longer than the cap stays whole. Whitespace runs in a
 * cut sentence collapse to one space, so a newline breaks like a space. */
export function speechChunks(text: string): string[] {
  const chunks: string[] = [];
  for (const sentence of sentences(text)) {
    let rest =
      sentence.length > MAX_CHUNK_CHARS
        ? sentence.replace(/\s+/g, " ")
        : sentence;
    while (rest.length > MAX_CHUNK_CHARS) {
      const pause = lastPauseEnd(rest);
      const space = rest.lastIndexOf(" ", MAX_CHUNK_CHARS);
      const cut = pause > 0 ? pause : space > 0 ? space : rest.indexOf(" ");
      if (cut < 0) break;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    chunks.push(rest);
  }
  return chunks;
}

/** The structural subset of MsEdgeTTS this module uses — the same trick
 * `PtyLike` plays for node-pty, so tests inject a fake and need no network. */
export interface EdgeClient {
  setMetadata(voice: string, format: string): Promise<void>;
  toStream(text: string): { audioStream: NodeJS.ReadableStream };
  close(): void;
}

export interface EdgeTtsDeps {
  Client: new () => EdgeClient;
  /** One diagnostic line per failed try; never carries the spoken text. */
  log?: (line: string) => void;
}

type SentenceResult = { audio: Uint8Array } | { reason: string };

export function createEdgeTts(deps: EdgeTtsDeps) {
  const log = deps.log ?? (() => undefined);
  // A client per try: the socket idles out between utterances, and a
  // reconnect-on-stale path costs more than a handshake saves.
  function startTry(
    text: string,
    onAudio: () => void,
  ): { result: Promise<SentenceResult>; cancel: () => void } {
    let client: EdgeClient | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    let cancelled = false;
    let closed = false;
    let settle: ((value: "quiet" | "cancelled") => void) | undefined;

    const closeOnce = () => {
      if (closed) return;
      closed = true;
      client?.close();
    };

    const cancel = () => {
      if (done) return;
      cancelled = true;
      done = true;
      clearTimeout(timer);
      closeOnce();
      settle?.("cancelled");
    };

    const result = (async (): Promise<SentenceResult> => {
      // The reason only, never the sentence: the log must not carry the line.
      const fail = (reason: string) => {
        console.warn(`[edge] sentence failed: ${reason.slice(0, 160)}`);
        return { reason };
      };
      try {
        const c = (client = new deps.Client());
        const interrupt = new Promise<"quiet" | "cancelled">((resolve) => {
          settle = resolve;
        });
        const rearm = () => {
          if (done) return;
          clearTimeout(timer);
          timer = setTimeout(() => settle?.("quiet"), IDLE_MS);
        };
        const collect = async () => {
          rearm();
          await c.setMetadata(EDGE_VOICE, FORMAT);
          // Skip toStream once cancelled or timed out, because calling it on a
          // closed client opens a fresh connection that nobody closes.
          if (done) return new Uint8Array();
          rearm();
          let heard = false;
          const chunks: Buffer[] = [];
          for await (const chunk of c.toStream(text).audioStream) {
            if (done) return new Uint8Array();
            rearm();
            if (!heard) {
              heard = true;
              onAudio();
            }
            chunks.push(Buffer.from(chunk as Buffer));
          }
          return new Uint8Array(Buffer.concat(chunks));
        };
        // The loser of the race still settles later; its catch keeps a late
        // stream error from surfacing as an unhandled rejection.
        const outcome = await Promise.race([
          collect().catch((err: unknown) =>
            err instanceof Error ? err : new Error(String(err)),
          ),
          interrupt,
        ]);
        if (cancelled || outcome === "cancelled") {
          return { reason: "cancelled" };
        }
        if (outcome === "quiet") return fail(`no audio for ${IDLE_MS} ms`);
        if (outcome instanceof Error) return fail(outcome.message);
        return outcome.length ? { audio: outcome } : fail("empty stream");
      } catch (err) {
        if (cancelled) return { reason: "cancelled" };
        return fail(err instanceof Error ? err.message : String(err));
      } finally {
        done = true;
        clearTimeout(timer);
        closeOnce();
      }
    })();

    return { result, cancel };
  }

  function racePart(text: string, label: string): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      // `live` are the unfinished tries, `flowing` those of them that sent audio.
      type LiveTry = { cancel: () => void };
      const live = new Set<LiveTry>();
      const flowing = new Set<LiveTry>();
      let started = 0;
      let finished = false;
      let hedge: ReturnType<typeof setTimeout> | undefined;

      const finish = (audio: Uint8Array | null) => {
        if (finished) return;
        finished = true;
        clearTimeout(hedge);
        resolve(audio);
        for (const other of live) other.cancel();
        live.clear();
        flowing.clear();
      };

      const start = () => {
        const n = ++started;
        const began = Date.now();
        const note = `${label} try ${n}`;
        clearTimeout(hedge);
        if (started < MAX_TRIES) {
          hedge = setTimeout(() => {
            if (!finished && started < MAX_TRIES && flowing.size === 0) start();
          }, HEDGE_MS);
        }
        const attempt = startTry(text, () => {
          if (finished || !live.has(attempt)) return;
          flowing.add(attempt);
          clearTimeout(hedge);
        });
        live.add(attempt);
        void attempt.result.then((res) => {
          if (finished) return;
          live.delete(attempt);
          flowing.delete(attempt);
          const ms = Date.now() - began;
          if ("audio" in res) {
            if (n > 1) log(`${note} ok after ${ms} ms`);
            finish(res.audio);
            return;
          }
          if (started < MAX_TRIES && flowing.size === 0) {
            log(`${note} ${res.reason} after ${ms} ms → retrying`);
            start();
          } else if (live.size === 0) {
            log(`${note} ${res.reason} after ${ms} ms → line dropped`);
            finish(null);
          } else {
            log(
              `${note} ${res.reason} after ${ms} ms → waiting for another try`,
            );
          }
        });
      };

      start();
    });
  }

  return {
    // Edge sends audio at about real time, so one request for a long line
    // keeps the renderer waiting about as long as the line plays. Each
    // part is its own request, fetched in parallel, and MP3 frames join
    // byte for byte. Each part races up to MAX_TRIES clients, opening a
    // hedge after HEDGE_MS of silence until audio flows.
    async speak(text: string): Promise<Uint8Array | null> {
      const parts = speechChunks(text);
      if (!parts.length) return null;
      const audio: Uint8Array[] = [];
      let next = 0;
      let failed = false;
      const worker = async () => {
        while (!failed && next < parts.length) {
          const i = next++;
          const label = `part ${i + 1}/${parts.length} chars ${parts[i].length}`;
          const bytes = await racePart(parts[i], label);
          if (!bytes) {
            failed = true;
            continue;
          }
          audio[i] = bytes;
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(PARALLEL, parts.length) }, worker),
      );
      // One voice per line: a part still missing after all tries sends the
      // whole line to the OS voice rather than switching voices mid-line.
      if (failed) return null;
      return new Uint8Array(Buffer.concat(audio));
    },
  };
}

export type EdgeTts = ReturnType<typeof createEdgeTts>;
