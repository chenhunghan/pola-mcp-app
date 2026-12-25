/**
 * One request from a person's own computer. Not fetch(): in Node.js it sends a
 * request again by itself after some answers (421).
 */
import { request } from "node:https";
import { Unexpected } from "../tell.js";
import { isNo, MOST_BYTES, NoAnswer, type Send, tooLarge, waitOf } from "./send.js";

export const send: Send = ({ method, url, headers, body, ms, most = MOST_BYTES }) =>
  new Promise((resolve, reject) => {
    let fail = () => reject(new NoAnswer());
    const req = request(url.href, {
      method,
      headers: { ...headers, ...(body !== undefined && { "Content-Length": String(Buffer.byteLength(body)) }) },
      signal: AbortSignal.timeout(ms),
      // One connection for each request: nothing is kept open between them
      agent: false,
    });
    req.once("response", (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const header = (name: string) => {
        const value = res.headers[name];
        return typeof value === "string" ? value : undefined;
      };
      const start = { status: res.statusCode ?? 0, wait: waitOf(header), body: "" };
      const no = isNo(start.status);
      if (no) fail = () => resolve(start);
      res.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        if ((size += chunk.length) <= most) return;
        // First, or what has come so far could still pass for the whole answer
        if (no) fail();
        else reject(new Unexpected(tooLarge(most)));
        req.destroy();
      });
      res.once("end", () => resolve({ ...start, body: Buffer.concat(chunks).toString("utf8") }));
      // An answer that breaks off ends with "close" only
      res.once("close", () => fail()).once("error", () => fail());
    });
    // Without "close", an answer that is neither would be waited for forever (101)
    req.once("error", () => fail()).once("close", () => fail());
    req.end(body);
  });
