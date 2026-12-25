import { expect, test } from "vitest";
import { readForm } from "../src/form.js";

/** A body in pieces of this size */
async function* pieces(text: string, size: number, seen = { bytes: 0 }) {
  const bytes = new TextEncoder().encode(text);
  for (let i = 0; i < bytes.length; i += size) {
    seen.bytes += Math.min(size, bytes.length - i);
    yield bytes.subarray(i, i + size);
  }
}

test("fields come whole, however they're cut into pieces", async () => {
  const text = new URLSearchParams({ action: "keys", id: "Yö +&=", secret: "%" }).toString();
  expect(Object.fromEntries(await readForm(pieces(text, 3)))).toEqual({ action: "keys", id: "Yö +&=", secret: "%" });
});
test("what's too large is read to its end, and not kept", async () => {
  const seen = { bytes: 0 };
  const text = `action=delete&x=${"x".repeat(100_000)}`;
  expect([...(await readForm(pieces(text, 5000, seen)))]).toEqual([]);
  expect(seen.bytes).toBe(text.length);
});
test("nothing has no fields", async () => {
  expect([...(await readForm(null))]).toEqual([]);
});
