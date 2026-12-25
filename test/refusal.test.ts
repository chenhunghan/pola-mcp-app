/** A refusal whose page is lost, by both ways that a request goes out. */
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, test } from "vitest";
import { send } from "../src/polar/http.js";
import { fetchOnce } from "../src/worker/fetch-once.js";
import { later } from "./support/setup.js";

async function answering(answer: (res: ServerResponse) => void): Promise<string> {
  const server = createServer((_, res) => answer(res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env["FAKE_POLAR"] = origin;
  later(() => {
    delete process.env["FAKE_POLAR"];
    server.closeAllConnections();
    server.close();
  });
  return origin;
}

const HEADERS = { "Content-Type": "text/html", "Retry-After": "60" };
const LOST: [string, (res: ServerResponse) => void][] = [
  ["breaks off", (res) => (res.write("half"), setTimeout(() => res.destroy(), 20))],
  ["is too long", (res) => res.end("x".repeat(2000))],
];

describe.each([
  ["on a computer", () => (url: URL) => send({ method: "GET", url, headers: {}, ms: 5000, most: 1000 })],
  ["on Cloudflare", (origin: string) => (path: URL) => ((url) => fetchOnce({ method: "GET", url, headers: {}, ms: 5000, most: 1000 }))(new URL(path.pathname, origin))],
])("%s", (_, way) => {
  test.each(LOST)("a refusal is one as soon as it begins, also when its page %s", async (_, lose) => {
    for (const status of [429]) {
      const ask = way(await answering((res) => lose(res.writeHead(status, HEADERS))));
      expect(await ask(new URL("https://service.example/x"))).toEqual({ status, wait: "60", body: "" });
    }
  });

  test.each(LOST)("nothing else is an answer when its page %s", async (_, lose) => {
    for (const status of [200, 403, 500]) {
      const ask = way(await answering((res) => lose(res.writeHead(status, HEADERS))));
      await expect(ask(new URL("https://service.example/x"))).rejects.toThrow();
    }
  });
});
