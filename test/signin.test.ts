import { describe, expect, test } from "vitest";
import { BASIC, scopesOf } from "../src/polar/names.js";
import { BACK, connect, FRIDAY, here, memory } from "./support/here.js";

const paramsOf = (address: string) => new URL(address).searchParams;
/** Up to where Polar's page sends the browser back */
async function begun(o: Parameters<typeof here>[0] = {}) {
  const h = await here({ connected: false, ...o });
  const { id, secret } = h.fake.register(BACK);
  h.setup.saveKeys(id, secret);
  const page = h.setup.start(BACK, "Europe/Helsinki")!;
  return { ...h, id, secret, page, back: h.fake.allowAt(page) };
}
const exchanges = (h: { fake: { heard: { form: URLSearchParams }[] } }) => h.fake.heard.filter((r) => r.form.get("grant_type") === "authorization_code").length;

describe("coming back from Polar", () => {
  test("connects, once", async () => {
    const h = await begun();
    const shown = await h.setup.finish(paramsOf(h.back));
    expect(h.setup.result(shown!)).toBe("done");
    expect(await h.ask("watch_connection")).toContain("Polar is connected here since 25 December");
    // The same again says how it went, and sends nothing
    expect(await h.setup.finish(paramsOf(h.back))).toBe(shown);
    expect(exchanges(h)).toBe(1);
  });
  test("two at the same moment give one exchange, and both hear how it went", async () => {
    const h = await begun();
    const go = h.fake.hold(/token/);
    const both = [h.setup.finish(paramsOf(h.back)), h.setup.finish(paramsOf(h.back))];
    go();
    const [one, two] = await Promise.all(both);
    expect(one).toBe(two);
    expect(h.setup.result(two!)).toBe("done");
    expect(exchanges(h)).toBe(1);
  });
  test("a foreign, missing or old state is worth nothing", async () => {
    const h = await begun();
    const query = paramsOf(h.back);
    for (const state of ["another", ""]) expect(await h.setup.finish(new URLSearchParams({ code: query.get("code")!, state }))).toBeUndefined();
    expect(await h.setup.finish(new URLSearchParams({ code: query.get("code")! }))).toBeUndefined();
    h.clock.now += 10 * 60_000;
    expect(await h.setup.finish(query)).toBeUndefined();
    expect(exchanges(h)).toBe(0);
  });
  test("one begun before another isn't good any more", async () => {
    const h = await begun();
    h.setup.start(BACK, "Europe/Helsinki");
    expect(await h.setup.finish(paramsOf(h.back))).toBeUndefined();
  });

  test.each(["disconnect", "forget", "other keys"])("%s while the code is exchanged: nothing comes back", async (what) => {
    const h = await begun();
    const go = h.fake.hold(/token/);
    const finishing = h.setup.finish(paramsOf(h.back));
    if (what === "disconnect") h.store.disconnect();
    else if (what === "forget") h.store.forget();
    else h.setup.saveKeys("another", "secret");
    go();
    await finishing;
    expect(h.store.get("signIn")).toBeUndefined();
    expect(await h.ask("watch_connection")).toContain("isn't connected");
    if (what === "forget") expect(h.db.all("SELECT name FROM kept")).toEqual([]);
  });

  test("the four ways that it can fail are told apart", async () => {
    const no = await begun();
    const shown = await no.setup.finish(paramsOf(no.fake.allowAt(no.setup.start(BACK, "UTC")!, { no: true })));
    expect(no.setup.result(shown!)).toBe("no");

    const wrong = await begun();
    wrong.fake.apps.get(wrong.id)!.secret = "changed";
    expect(wrong.setup.result((await wrong.setup.finish(paramsOf(wrong.back)))!)).toBe("keys");

    const late = await begun();
    const query = paramsOf(late.back);
    query.set("code", "not one of Polar's");
    expect(late.setup.result((await late.setup.finish(query))!)).toBe("late");

    const lost = await begun();
    lost.fake.instead = () => "silence";
    expect(lost.setup.result((await lost.setup.finish(paramsOf(lost.back)))!)).toBe("silent");
    expect(exchanges(lost)).toBe(1);

    const busy = await begun();
    busy.fake.instead = () => ({ status: 429, headers: { "Retry-After": "120" } });
    expect(busy.setup.result((await busy.setup.finish(paramsOf(busy.back)))!)).toBe("busy");
    expect(busy.store.pausedUntil).toBe(FRIDAY + 120_000);
  });

  test("a new connection doesn't end the one there is until it's complete", async () => {
    const h = await here();
    const before = h.store.get("signIn")!.n;
    const { id, secret } = h.fake.register(BACK);
    h.setup.saveKeys(id, secret);
    expect(await h.ask("watch_overview")).toContain("Sleep:");
    expect(h.store.get("signIn")!.n).toBe(before);
    await h.setup.finish(paramsOf(h.fake.allowAt(h.setup.start(BACK, "UTC")!)));
    expect(h.store.get("signIn")!.n).not.toBe(before);
    expect(h.store.get("signIn")!.client.id).toBe(id);
  });
  test("one that began before another one was made can't replace it", async () => {
    const h = await begun();
    const other = await begun({ db: h.db, fake: h.fake });
    // `h`'s attempt has been overwritten by the other's
    expect(await h.setup.finish(paramsOf(h.back))).toBeUndefined();
    expect(h.setup.result((await other.setup.finish(paramsOf(other.back)))!)).toBe("done");
  });

  test("keys with a space, or none, aren't keys", async () => {
    const { setup } = await here({ connected: false });
    expect(setup.saveKeys("", "x")).toBe(false);
    expect(setup.saveKeys("an id", "x")).toBe(false);
    expect(setup.saveKeys(" id ", "secret\n")).toBe(true);
    expect(setup.start("https://x.example/polar/back", "UTC")).toContain("client_id=id&");
  });
});

test("what the person left out is told, and not called a lack of data", async () => {
  const h = await here({ connected: false });
  await connect(h.setup, h.fake, undefined, { without: ["sleep:read"] });
  h.fake.heard = [];
  expect(await h.ask("watch_sleep")).toMatch(/hasn't allowed sleep at Polar/);
  expect(h.fake.asked).toBe(0);
  const overview = await h.ask("watch_overview");
  expect(overview).toContain("Not allowed at Polar: Sleep.");
  expect(overview).toContain("Nightly Recharge: ");
  expect(await h.ask("watch_connection")).toContain("Not allowed: sleep.");
});

describe("the kinds that came later", () => {
  /** As a release before them left it */
  async function old(scopes: string[] | undefined) {
    const h = await here({ connected: false });
    await connect(h.setup, h.fake, undefined, {}, true);
    const { asked: _, scopes: __, ...before } = h.store.get("signIn")!;
    h.store["put"]("signIn", { ...before, ...(scopes && { scopes }) });
    h.fake.heard = [];
    return h;
  }
  test.each([scopesOf(BASIC), undefined])("a sign-in from before them goes on, and says that connecting again adds them (%#)", async (scopes) => {
    const h = await old(scopes);
    expect(await h.ask("watch_overview")).toContain("Sleep: asleep");
    const asked = h.fake.asked;
    await expect(h.polar.begin().get("diary", "/calendar/list")).rejects.toThrow(/made without the diary.*Everything else goes on working.*connects again/);
    expect(h.fake.asked).toBe(asked);
    const said = await h.ask("watch_connection");
    expect(said).toMatch(/Not in this connection yet: the diary, beat-to-beat intervals, .*connect again to add them/);
    expect(said).not.toContain("Not allowed");
    // A renewal keeps that
    h.clock.now += 12 * 3_600_000;
    expect(await h.ask("watch_sleep")).toContain("asleep");
    expect(await h.ask("watch_connection")).toContain("Not in this connection yet");
  });
  test("a key that doesn't allow them: the sign-in there is stays, and the basics can be connected", async () => {
    const h = await old(undefined);
    const before = h.store.get("signIn")!;
    h.fake.apps.get(before.client.id)!.scopes = scopesOf(BASIC);
    const shown = await h.setup.finish(paramsOf(h.fake.allowAt(h.setup.start(BACK, "UTC")!)));
    expect([h.setup.result(shown!), h.setup.couldAskLess]).toEqual(["scope", true]);
    expect(h.store.get("signIn")).toEqual(before);
    const again = await h.setup.finish(paramsOf(h.fake.allowAt(h.setup.start(BACK, "UTC", true)!)));
    expect([h.setup.result(again!), h.setup.couldAskLess]).toEqual(["done", false]);
    expect(await h.ask("watch_connection")).toContain("Not in this connection yet: the diary");
  });
  test("Polar gives fewer without an error: said as not allowed, or found out when it's asked", async () => {
    for (const tells of [true, false]) {
      const h = await here({ connected: false });
      const { id, secret } = h.fake.register(BACK);
      h.fake.apps.get(id)!.scopes = scopesOf(BASIC);
      Object.assign(h.fake, { beyond: "fewer", tellsScope: tells });
      h.setup.saveKeys(id, secret);
      expect(h.setup.result((await h.setup.finish(paramsOf(h.fake.allowAt(h.setup.start(BACK, "UTC")!))))!)).toBe("done");
      expect(await h.ask("watch_overview")).toContain("Sleep: asleep");
      await expect(h.polar.begin().get("diary", "/calendar/list")).rejects.toThrow(tells ? /hasn't allowed the diary/ : /refused to give the diary\. Perhaps the person or their key doesn't allow it.*connect again/);
      expect(await h.ask("watch_connection")).toMatch(tells ? /Not allowed: the diary/ : /didn't say what the person allowed/);
    }
  });
});

test("another key over the same storage asks to connect again", async () => {
  const db = memory();
  await here({ db });
  const h = await here({ db, connected: false, secret: "another secret of at least 32 characters, for tests" });
  const { text } = await h.raw("watch_overview");
  expect(text).toMatch(/isn't connected here/);
  expect(await connect(h.setup, h.fake)).toBe("done");
});
test("nothing readable is stored", async () => {
  const h = await here();
  const kept = JSON.stringify(h.db.all("SELECT * FROM kept"));
  const s = h.store.get("signIn")!;
  for (const secret of [s.access, s.refresh, s.client.id, s.client.secret]) expect(kept).not.toContain(secret);
});

test("the old sign-in ends while the person is on Polar's page: the new one is taken", async () => {
  const h = await here();
  h.clock.now += 2 * 3_600_000;
  const back = h.fake.allowAt(h.setup.start(BACK, "Europe/Helsinki")!);
  h.fake.signIns = [];
  expect(await h.ask("watch_recharge")).toMatch(/has ended the sign-in/);
  const shown = await h.setup.finish(new URL(back).searchParams);
  expect(h.setup.result(shown!)).toBe("done");
  expect(await h.ask("watch_recharge")).toContain("of 6");
});
