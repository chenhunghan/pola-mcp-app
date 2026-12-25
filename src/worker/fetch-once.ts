/**
 * One request to Polar from Cloudflare. With "manual", fetch() doesn't follow an
 * answer elsewhere. When a connection that was used before breaks off, it sends
 * a GET again by itself, which does no harm here, and never a POST.
 */
import { MOST_BYTES, NoAnswer, type Send, tooLarge, waitOf } from "../polar/send.js";
import { Unexpected } from "../tell.js";

export const fetchOnce: Send = async ({ method, url, headers, body, ms, most = MOST_BYTES }) => {
  // Not AbortSignal.timeout(): that would keep the object awake for all this time, also after the answer
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), ms);
  try {
    const res = await fetch(url, { method, headers, ...(body !== undefined && { body }), redirect: "manual", signal: late.signal });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      if ((size += chunk.length) > most) throw new Unexpected(tooLarge(most));
      chunks.push(chunk);
    }
    return { status: res.status, wait: waitOf((name) => res.headers.get(name) ?? undefined), body: Buffer.concat(chunks).toString("utf8") };
  } catch (err) {
    throw err instanceof Unexpected ? err : new NoAnswer();
  } finally {
    clearTimeout(timer);
  }
};
