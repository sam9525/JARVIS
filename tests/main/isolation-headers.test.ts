import { describe, expect, it } from "vitest";
import type { Session } from "electron";
import {
  installIsolationHeaders,
  withIsolationHeaders,
} from "../../src/main/isolation-headers";

const COOP = "Cross-Origin-Opener-Policy";
const COEP = "Cross-Origin-Embedder-Policy";

describe("withIsolationHeaders", () => {
  it("adds COOP and COEP to a response with no headers", () => {
    expect(withIsolationHeaders(undefined)).toEqual({
      [COOP]: ["same-origin"],
      [COEP]: ["require-corp"],
    });
  });

  it("keeps the response's own headers", () => {
    expect(withIsolationHeaders({ "Content-Type": ["text/html"] })).toEqual({
      "Content-Type": ["text/html"],
      [COOP]: ["same-origin"],
      [COEP]: ["require-corp"],
    });
  });

  it("replaces an existing value whatever its case", () => {
    const result = withIsolationHeaders({
      "cross-origin-embedder-policy": ["unsafe-none"],
    });
    expect(result[COEP]).toEqual(["require-corp"]);
    expect(Object.keys(result).filter((k) => /embedder/i.test(k))).toEqual([
      COEP,
    ]);
    expect(result["cross-origin-embedder-policy"]).toBeUndefined();
  });
});

describe("installIsolationHeaders", () => {
  it("registers one onHeadersReceived listener that answers with the new headers", () => {
    type Listener = (
      details: { responseHeaders?: Record<string, string[]> },
      callback: (response: {
        responseHeaders?: Record<string, string[]>;
      }) => void,
    ) => void;
    const listeners: Listener[] = [];
    const fake = {
      webRequest: { onHeadersReceived: (l: Listener) => listeners.push(l) },
    } as unknown as Session;

    installIsolationHeaders(fake);

    expect(listeners).toHaveLength(1);
    let answer: unknown;
    listeners[0]({ responseHeaders: {} }, (r) => (answer = r));
    expect(answer).toEqual({ responseHeaders: withIsolationHeaders({}) });
  });
});
