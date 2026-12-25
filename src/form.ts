/** Forms from our own pages, read the same way on a person's own computer and on Cloudflare. */

/** Nothing here comes near this */
const MOST_BYTES = 16 * 1024;

/** Read to its end, or the browser shows no answer; what's too much isn't kept. */
export async function readForm(body: AsyncIterable<Uint8Array> | null): Promise<URLSearchParams> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) if ((size += chunk.length) <= MOST_BYTES) chunks.push(chunk);
  return new URLSearchParams(size > MOST_BYTES ? "" : Buffer.concat(chunks).toString("utf8"));
}
