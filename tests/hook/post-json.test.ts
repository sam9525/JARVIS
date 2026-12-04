import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { postJson } from "../../src/hook/post-json.mjs";

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

async function startServer(delayMs: number | null) {
  const seen: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ headers: req.headers, body });
      if (delayMs === null) return; // never answers
      setTimeout(
        () =>
          res
            .writeHead(200, { "content-type": "application/json" })
            .end('{"ok":true}'),
        delayMs,
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return {
    seen,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  };
}

describe("postJson", () => {
  it("posts JSON with the given headers and returns the parsed reply", async () => {
    const { seen, url } = await startServer(50);
    const out = await postJson(`${url}/x`, { "x-jarvis": "1" }, { a: 1 }, 2000);
    expect(out).toEqual({ ok: true });
    expect(seen[0].headers["x-jarvis"]).toBe("1");
    expect(seen[0].headers["content-type"]).toBe("application/json");
    expect(JSON.parse(seen[0].body)).toEqual({ a: 1 });
  });

  it("rejects with a TimeoutError when its own bound passes first", async () => {
    const { url } = await startServer(null);
    const err = await postJson(`${url}/x`, {}, {}, 200).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("TimeoutError");
  });

  it("rejects with ECONNREFUSED when nothing listens on the port", async () => {
    const { url } = await startServer(0);
    for (const s of servers.splice(0)) s.close();
    await new Promise((r) => setTimeout(r, 50));
    const err = await postJson(`${url}/x`, {}, {}, 2000).catch(
      (e: NodeJS.ErrnoException) => e,
    );
    expect(err.code).toBe("ECONNREFUSED");
  });
});
