/** What keeps others out, with a clock of the test's own. In Node.js, where the same SQLite and crypto are. */
import { describe, expect, test } from "vitest";
import { Kept } from "../../src/kept.js";
import { Keys, same } from "../../src/keys.js";
import { type Env, keysOf, mine } from "../../src/worker/env.js";
import { goodPin, LIMITS, tooEasy, Vault } from "../../src/worker/vault.js";
import { network, ours } from "../../src/worker/view.js";
import { memory } from "../support/here.js";

const KEYS = new Keys("k".repeat(32));
const HOUR = 3_600_000;

function vault(pin: string | undefined = "246813") {
  const db = memory();
  const clock = { now: 1_800_000_000_000 };
  const make = (own = pin, keys = KEYS) => new Vault(new Kept(db, keys, () => clock.now), keys, own);
  return { clock, make, vault: make(), saved: () => JSON.stringify(db.all("SELECT * FROM kept")) };
}

describe("the PIN", () => {
  test("four characters are enough; fewer, and the first ones that anyone would try, are like none", () => {
    expect(LIMITS.leastPin).toBe(4);
    for (const pin of ["2468", "kissa9", "a longer one, which is better"]) expect(vault(pin).vault.checkPin(pin, "a")).toEqual({ ok: true });
    for (const pin of ["246", "", "1111", "1234", "4321", "123456", "567890", "aaaaaaaa"]) expect(vault(pin).vault.checkPin(pin, "a"), pin).toEqual({ ok: false, why: "unset" });
    expect([goodPin("112233"), tooEasy("123457")]).toEqual([true, false]);
  });

  test("five wrong ones close it for that address for 15 minutes, also for the right one", () => {
    const { vault: v, clock } = vault();
    for (let i = 1; i < LIMITS.wrong; i++) expect(v.checkPin("0", "a")).toEqual({ ok: false, why: "wrong" });
    expect(v.checkPin("0", "a")).toMatchObject({ why: "locked" });
    expect(v.checkPin("246813", "a")).toEqual({ ok: false, why: "locked", waitMs: LIMITS.waitMs });
    expect(v.checkPin("246813", "b")).toEqual({ ok: true });
    clock.now += LIMITS.waitMs + 1;
    expect(v.checkPin("246813", "a")).toEqual({ ok: true });
  });

  test("each wrong one counts until it's 15 minutes old: waiting for the end of a window brings nothing more", () => {
    const { vault: v, clock } = vault();
    const tries = () => {
      let n = 0;
      while (n < 20 && !("waitMs" in v.checkPin("0", "a"))) n++;
      return n;
    };
    v.checkPin("0", "a");
    clock.now += LIMITS.waitMs - 1000;
    // Used up just before the first one is too old
    expect(tries()).toBe(3);
    const locked = v.checkPin("246813", "a") as { waitMs: number };
    expect(locked.waitMs).toBe(1000);
    clock.now += 1001;
    // One is free again, not five
    expect(tries()).toBe(0);
    const { waitMs } = v.checkPin("246813", "a") as { waitMs: number };
    clock.now += waitMs;
    expect(v.checkPin("246813", "a")).toEqual({ ok: true });
  });

  test("guesses from many addresses run out too, and a new PIN starts over", () => {
    const { vault: v, make } = vault();
    for (let i = 0; i < LIMITS.wrongPerDay; i++) v.checkPin("0", `address ${i}`);
    expect(v.checkPin("246813", "the owner's")).toEqual({ ok: false, why: "locked-for-all", waitMs: 24 * HOUR });
    expect(make("864213").checkPin("864213", "the owner's")).toEqual({ ok: true });
    const again = vault();
    for (let i = 0; i < LIMITS.wrongPerDay; i++) again.vault.checkPin("0", `address ${i}`);
    again.clock.now += 24 * HOUR + 1;
    expect(again.vault.checkPin("246813", "the owner's")).toEqual({ ok: true });
  });

  test("isn't in the storage, not even as something it could be found from", () => {
    const { vault: v, saved } = vault();
    v.checkPin("246813", "a");
    expect(saved()).not.toContain(KEYS.fingerprint("246813"));
    expect(new Keys("l".repeat(32)).fingerprint("246813")).not.toBe(KEYS.fingerprint("246813"));
    expect(saved()).not.toContain("246813\"");
  });
});

describe("an assistant on its way in", () => {
  const what = { request: { clientId: "c" }, who: { name: "Test", host: "h", ownComputer: false }, browser: "mine" } as unknown as Parameters<Vault["connecting"]>[0];
  test("belongs to one browser, ends after 15 minutes, and is let in once", () => {
    const { vault: v, clock, saved } = vault();
    const id = v.connecting(what);
    expect(saved()).not.toContain("Test");
    expect(v.connection(id, "another")).toBeUndefined();
    expect(v.connection(id, "mine")).toEqual(what);
    expect([v.connected(id), v.connected(id)]).toEqual([true, false]);
    const late = v.connecting(what);
    clock.now += LIMITS.connectMs + 1;
    expect([v.connection(late, "mine"), v.connected(late)]).toEqual([undefined, false]);
  });
  test("a limit counts nothing when another one is full", () => {
    const { vault: v, clock } = vault();
    const [mine, all] = [{ what: "a", most: 1, ms: HOUR }, { what: "all", most: 2, ms: HOUR }];
    expect(v.allow(mine, all)).toEqual({ ok: true });
    for (let i = 0; i < 5; i++) expect(v.allow(mine, all)).toEqual({ ok: false, waitMs: HOUR });
    expect(v.allow({ ...mine, what: "b" }, all)).toEqual({ ok: true });
    clock.now += HOUR + 1;
    expect(v.allow(mine, all)).toEqual({ ok: true });
  });
});

describe("keys", () => {
  test("what's sealed opens only for the same purpose, with the same key, and unchanged", () => {
    const sealed = KEYS.seal("payments", "secret");
    expect(KEYS.open("payments", sealed)).toBe("secret");
    expect(KEYS.open("app", sealed)).toBeUndefined();
    expect(new Keys("l".repeat(32)).open("payments", sealed)).toBeUndefined();
    expect(KEYS.open("payments", `${sealed.slice(0, -2)}AA`)).toBeUndefined();
    expect(KEYS.open("payments", "")).toBeUndefined();
    expect(KEYS.seal("payments", "secret")).not.toBe(sealed);
    expect(() => new Keys("k".repeat(31))).toThrow("at least 32");
  });
  test("a signed value is taken only for what it was signed for", () => {
    const signed = KEYS.sign("settings", { round: 1 });
    expect(KEYS.verify("settings", signed)).toEqual({ round: 1 });
    expect(KEYS.verify("other", signed)).toBeUndefined();
    const other = `${Buffer.from('{"round":2}').toString("base64url")}.${signed.split(".")[1]}`;
    expect(KEYS.verify("settings", other)).toBeUndefined();
    expect([same("a", "a"), same("a", "ab"), same("", "a")]).toEqual([true, false, false]);
  });
});

test("one connection counts as one address", () => {
  expect(network("192.0.2.7")).toBe("192.0.2.7");
  expect(network("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
  expect(network("2001:DB8:0001:2::9")).toBe("2001:db8:1:2");
  expect(network("2001:db8::9")).toBe("2001:db8:0:0");
  expect(network("::ffff:192.0.2.7")).toBe("192.0.2.7");
});

test("a form is taken only from this server's own pages", () => {
  const from = (headers: Record<string, string>) => ours(new Request("https://a.example/settings", { method: "POST", headers }));
  expect(from({ Origin: "https://a.example" })).toBe(true);
  expect(from({ Origin: "https://b.example" })).toBe(false);
  expect(from({ Origin: "null" })).toBe(false);
  expect(from({})).toBe(false);
  expect(from({ "Sec-Fetch-Site": "same-origin" })).toBe(true);
  expect(from({ "Sec-Fetch-Site": "same-site" })).toBe(false);
});

test("the object is asked for only inside the EU", () => {
  const of = (jurisdiction: (where: string) => unknown) => ({ OWN: { jurisdiction, idFromName: (name: string) => name, get: (name: string) => `anywhere: ${name}` } }) as unknown as Env;
  const inside = { idFromName: (name: string) => name, get: (name: string) => `EU: ${name}` };
  expect(mine(of((where) => (where === "eu" ? inside : undefined)))).toBe("EU: owner");
  const refuses = (why: string) => of(() => { throw new Error(why); });
  expect(() => mine(refuses("Something else"))).toThrow("Something else");
  // The simulator on a developer's computer
  expect(mine(refuses("Jurisdiction restrictions are not implemented in workerd."))).toBe("anywhere: owner");
});

test("a request that ends while the key is loading doesn't stop the ones after it", async () => {
  const answers = [new Promise<string>(() => undefined), Promise.reject(new Error("Not now")), Promise.resolve("k".repeat(64))];
  const env = { OWN: { jurisdiction: () => ({ idFromName: (name: string) => name, get: () => ({ madeKey: () => answers.shift() }) }) } } as unknown as Env;
  void keysOf(env);
  await expect(keysOf(env)).rejects.toThrow("Not now");
  const keys = await keysOf(env);
  // Loaded once: another question would get no answer
  expect(await keysOf(env)).toBe(keys);
});
