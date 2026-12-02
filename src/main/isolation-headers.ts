import type { Session } from "electron";

const ISOLATION_HEADERS: Record<string, string> = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// ONNX Runtime Web uses one thread unless the page is cross-origin isolated.
export function withIsolationHeaders(
  headers: Record<string, string[]> | undefined,
): Record<string, string[]> {
  const ours = Object.keys(ISOLATION_HEADERS).map((name) => name.toLowerCase());
  const kept = Object.fromEntries(
    Object.entries(headers ?? {}).filter(
      ([name]) => !ours.includes(name.toLowerCase()),
    ),
  );
  const added = Object.fromEntries(
    Object.entries(ISOLATION_HEADERS).map(([name, value]) => [name, [value]]),
  );
  return { ...kept, ...added };
}

export function installIsolationHeaders(session: Session): void {
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: withIsolationHeaders(details.responseHeaders),
    });
  });
}
