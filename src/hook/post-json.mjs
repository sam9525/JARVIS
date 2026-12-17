// POSTs JSON to the app's localhost listener and returns the parsed reply.
// node:http, not fetch: fetch gives up on any reply that takes longer than
// 300 s to start (undici's headersTimeout), and peer_wait and jarvis_watch
// park on the app for up to 1800 s and 300 s. timeoutMs is the only bound.
import http from "node:http";

/**
 * Rejects with an Error named "TimeoutError" when timeoutMs passes first, and
 * with the socket's error (code ECONNREFUSED when nothing listens) otherwise.
 */
export function postJson(url, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body ?? {});
    const req = http.request(url, {
      method: "POST",
      headers: {
        ...Object.fromEntries(
          Object.entries(headers).filter(([, v]) => v !== undefined),
        ),
        "content-type": "application/json",
        "content-length": Buffer.byteLength(payload),
      },
    });
    const timer = setTimeout(() => {
      const err = new Error(`no reply within ${timeoutMs} ms`);
      err.name = "TimeoutError";
      req.destroy(err);
    }, timeoutMs);
    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.on("response", (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      res.on("end", () => {
        clearTimeout(timer);
        try {
          resolve(JSON.parse(text));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.end(payload);
  });
}
