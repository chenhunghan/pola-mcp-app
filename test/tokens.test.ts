import { describe, expect, test } from "vitest";
import { pauseMs } from "../src/polar/client.js";
import { waitOf } from "../src/polar/send.js";
import { connect, here, memory } from "./support/here.js";
import { WEB_PAGE } from "./emulator/polar.js";

const HOUR = 3_600_000;
/** Connected, and the access token's time is over */
async function later(o: Parameters<typeof here>[0] = {}, hours = 13) {
  const h = await here(o);
  h.clock.now += hours * HOUR;
  h.fake.heard = [];
  return h;
}

describe("renewing", () => {
  test("two questions at once: one renewal, both answered", async () => {
    const h = await later();
    const [a, b] = await Promise.all([h.ask("watch_recharge"), h.ask("watch_tests")]);
    expect(a).toContain("of 6");
    expect(b).toContain("fitness test");
    expect(h.fake.renewals).toBe(1);
  });
  test("two processes over one storage: one renewal", async () => {
    const db = memory();
    const one = await here({ db });
    const two = await here({ db, fake: one.fake, connected: false });
    // Both use one lock, as on a computer
    const lock: { last: Promise<unknown> } = { last: Promise.resolve() };
    for (const h of [one, two]) h.polar.place.alone = (run) => (lock.last = lock.last.then(run, run)) as ReturnType<typeof run>;
    one.clock.now += 13 * HOUR;
    two.clock.now = one.clock.now;
    one.fake.now = () => one.clock.now;
    const answers = await Promise.all([one.ask("watch_recharge"), two.ask("watch_recharge")]);
    for (const text of answers) expect(text).toContain("of 6");
    expect(one.fake.renewals).toBe(1);
  });
  test("before the end, but not at every question", async () => {
    const h = await later({}, 1);
    await h.ask("watch_recharge");
    expect(h.fake.renewals).toBe(0);
    h.clock.now += 10.5 * HOUR;
    await h.ask("watch_recharge");
    await h.ask("watch_recharge");
    expect(h.fake.renewals).toBe(1);
  });
  test("tokens that live an hour aren't renewed every time", async () => {
    const h = await here({ connected: false });
    h.fake.expiresIn = 3600;
    await connect(h.setup, h.fake);
    for (let i = 0; i < 5; i++) await h.ask("watch_recharge");
    expect(h.fake.renewals).toBe(0);
  });
  test.each(["same", "none"] as const)("a refresh token that stays (%s) works again", async (renewal) => {
    const h = await later();
    h.fake.renewal = renewal;
    for (let i = 0; i < 3; i++, h.clock.now += 13 * HOUR) expect(await h.ask("watch_recharge")).toMatch(/of 6|none/i);
    expect(h.fake.renewals).toBe(3);
  });

  test("its answer is lost, and the old token still works", async () => {
    const h = await later();
    h.fake.loseRenewal = true;
    h.fake.oldWorks = true;
    const first = await h.raw("watch_recharge");
    expect(first).toMatchObject({ error: true });
    expect(first.text).toMatch(/isn't known whether that worked\. Try again at 3:11\./);
    // Not at once: it could be asked for over and over
    await h.ask("watch_recharge");
    expect(h.fake.renewals).toBe(1);
    h.clock.now += 6 * 60_000;
    expect(await h.ask("watch_recharge")).toContain("of 6");
    expect(h.fake.renewals).toBe(2);
  });
  test("its answer is lost, and the old token is dead: connect again", async () => {
    const h = await later();
    h.fake.loseRenewal = true;
    await h.ask("watch_recharge");
    expect(h.store.get("signIn")).toBeDefined();
    h.clock.now += 6 * 60_000;
    expect(await h.ask("watch_recharge")).toMatch(/Polar has ended the sign-in/);
    expect(await h.ask("watch_connection")).toMatch(/has to connect again/);
  });
  test("its answer is lost while the access token is still good: that one is used", async () => {
    const h = await later({}, 11.5);
    h.fake.loseRenewal = true;
    expect(await h.ask("watch_recharge")).toContain("of 6");
  });

  test.each([
    ["500", { status: 500 }],
    ["a web page", WEB_PAGE],
    ["429", { status: 429 }],
    ["nothing", "silence" as const],
    ["broken JSON", { status: 200, body: '{"access_token": "x' }],
    ["403", { status: 403, body: "{}" }],
  ])("%s doesn't end the sign-in", async (_, fault) => {
    const h = await later();
    h.fake.instead = (r) => (r.path === "/oauth/token" ? fault : undefined);
    expect((await h.raw("watch_recharge")).error).toBe(true);
    h.fake.instead = () => undefined;
    h.clock.now += 16 * 60_000;
    expect(await h.ask("watch_recharge")).toContain("of 6");
  });
  test("a secret that Polar doesn't take any more: the person enters it again", async () => {
    const h = await later();
    h.fake.apps.get(h.store.get("signIn")!.client.id)!.secret = "changed";
    for (let i = 0; i < 2; i++) expect(await h.ask("watch_recharge")).toMatch(/doesn't accept the person's client secret/);
    expect(h.fake.renewals).toBe(1);
    expect(await h.ask("watch_connection")).toMatch(/enter it again/);
  });

  test("saving fails after a renewal: the new pair isn't lost", async () => {
    const h = await later();
    const run = h.db.run;
    let full = true;
    h.fake.instead = (r) => {
      // From here on, when Polar has changed it, the disk is full
      if (r.path === "/oauth/token") h.db.run = (sql, ...v) => { if (full) throw new Error("full"); return run(sql, ...v); };
      return undefined;
    };
    expect(await h.ask("watch_recharge")).toContain("of 6");
    h.fake.instead = () => undefined;
    full = false;
    expect(await h.ask("watch_recharge")).toContain("of 6");
    expect(h.store.get("signIn")!.refresh).toBe(h.fake.signIns[0]!.refresh);
    expect(h.fake.renewals).toBe(1);
  });
  test("ended by the person while it's renewed: it doesn't come back", async () => {
    const h = await later();
    const go = h.fake.hold(/token/);
    const asked = h.ask("watch_recharge");
    await new Promise((r) => setTimeout(r, 20));
    h.store.disconnect();
    go();
    expect(await asked).toMatch(/ended or changed/);
    expect(h.store.get("signIn")).toBeUndefined();
  });
});

describe("another account is connected meanwhile", () => {
  test("a renewal of the old one doesn't replace it", async () => {
    const h = await later();
    const { promise, resolve: go } = Promise.withResolvers<undefined>();
    // Only the renewal waits
    h.fake.instead = (r) => (r.form.get("grant_type") === "refresh_token" ? promise : undefined);
    const asked = h.ask("watch_recharge");
    await new Promise((r) => setTimeout(r, 20));
    expect(await connect(h.setup, h.fake)).toBe("done");
    go(undefined);
    expect(await asked).toMatch(/ended or changed/);
    expect(h.store.get("signIn")!.refresh).toBe(h.fake.signIns[1]!.refresh);
  });
  test("data of the old one isn't told", async () => {
    const h = await later({}, 1);
    const go = h.fake.hold(/recharge/);
    const asked = h.ask("watch_recharge");
    await new Promise((r) => setTimeout(r, 20));
    await connect(h.setup, h.fake);
    go();
    expect(await asked).toMatch(/ended or changed/);
  });
});

test("the program ends while a renewal can't be saved: it tries again", async () => {
  const h = await later();
  const { run } = h.db;
  h.fake.instead = (r) => {
    if (r.path === "/oauth/token") h.db.run = () => { throw new Error("busy"); };
    return undefined;
  };
  expect(await h.ask("watch_recharge")).toContain("of 6");
  h.db.run = run;
  await h.setup.idle();
  expect(h.store.get("signIn")!.refresh).toBe(h.fake.signIns[0]!.refresh);
});
test("the storage is busy for a moment: saved before the answer", async () => {
  const h = await later();
  const { run } = h.db;
  let tries = 0;
  h.fake.instead = (r) => {
    if (r.path === "/oauth/token") h.db.run = (sql, ...v) => { if (++tries < 3) throw new Error("busy"); return run(sql, ...v); };
    if (/recharge/.test(r.path)) expect(h.store.get("signIn")!.refresh).toBe(h.fake.signIns[0]!.refresh);
    return undefined;
  };
  expect(await h.ask("watch_recharge")).toContain("of 6");
  expect(tries).toBeGreaterThanOrEqual(3);
});

test.each([
  ["the short one", { "ratelimit-reset": "300, 40000" }, 300],
  ["it isn't told which one: the short one", { "ratelimit-reset": "300, 40000", "ratelimit-usage": "20, 90", "ratelimit-limit": "500, 5000" }, 300],
  ["the day's", { "ratelimit-reset": "300, 40000", "ratelimit-usage": "20, 5000", "ratelimit-limit": "500, 5000" }, 40_000],
  ["both", { "ratelimit-reset": "300, 40000", "ratelimit-usage": "500, 5001", "ratelimit-limit": "500, 5000" }, 40_000],
  ["a day at most", { "ratelimit-reset": "300, 999999", "ratelimit-usage": "1, 5", "ratelimit-limit": "5, 5" }, 86_400],
  ["one number", { "ratelimit-reset": "120" }, 120],
  ["what's said in general goes first", { "retry-after": "60", "ratelimit-reset": "300, 40000" }, 60],
  ["nothing that can be read", { "ratelimit-reset": "soon" }, 900],
])("how long Polar wants to be left alone: %s", (_, headers: Record<string, string>, seconds) => {
  expect(pauseMs(waitOf((name) => headers[name]), 0) / 1000).toBe(seconds);
});

describe("401 for data", () => {
  test("a token that ended early is renewed once", async () => {
    const h = await later({}, 1);
    h.fake.signIns[0]!.ends = 0;
    expect(await h.ask("watch_recharge")).toContain("of 6");
    expect(h.fake.renewals).toBe(1);
  });
  test("a late one, for the token before, doesn't mark the new one", async () => {
    const h = await later({}, 1);
    const old = h.store.get("signIn")!.access;
    h.fake.signIns[0]!.ends = 0;
    await h.ask("watch_recharge");
    h.store.spent(old);
    await h.ask("watch_recharge");
    expect(h.fake.renewals).toBe(1);
  });
  test("refused all the same: said, not repeated, and nothing ends", async () => {
    const h = await later({}, 1);
    h.fake.instead = (r) => (r.path.startsWith("/v4") ? { status: 401 } : undefined);
    expect(await h.ask("watch_recharge")).toMatch(/though it was just renewed/);
    await h.ask("watch_recharge");
    expect(h.fake.renewals).toBe(1);
    h.fake.instead = () => undefined;
    expect(await h.ask("watch_recharge")).toContain("of 6");
  });
});

describe("limits", () => {
  test("after a 429 nothing is asked until its time, also after a restart", async () => {
    const h = await later({}, 1);
    h.fake.instead = () => ({ status: 429, headers: { "Retry-After": "600" } });
    expect(await h.ask("watch_recharge")).toMatch(/wait until 15:15/);
    const again = await here({ db: h.db, fake: h.fake, connected: false, now: h.clock.now });
    h.fake.instead = () => undefined;
    const asked = h.fake.asked;
    expect(await again.ask("watch_recharge")).toMatch(/wait until 15:15/);
    expect(h.fake.asked).toBe(asked);
    again.clock.now += 601_000;
    expect(await again.ask("watch_recharge")).toContain("of 6");
  });
  test("an answer that never ends is cut off, and the next question works", async () => {
    const h = await later({}, 1);
    h.fake.instead = () => "slow";
    expect(await h.ask("watch_recharge")).toMatch(/didn't answer.*doesn't mean that there's no data/);
    h.fake.instead = () => undefined;
    expect(await h.ask("watch_recharge")).toContain("of 6");
  });
  test("silence costs few requests, however many days are asked for", async () => {
    const h = await later({}, 1);
    h.fake.instead = () => "silence";
    await h.ask("watch_activity", { from: "2026-12-01" });
    expect(h.fake.asked).toBeLessThanOrEqual(8);
  });
  test("a question that ends early doesn't harm the next one", async () => {
    const h = await later();
    const go = h.fake.hold(/token|sleeps/);
    const first = h.client.callTool({ name: "watch_sleep", arguments: {} }, { timeout: 30 }).catch(() => "gone");
    expect(await first).toBe("gone");
    go();
    expect(await h.ask("watch_sleep")).toContain("asleep");
  });
  test("a question that comes while another one renews waits for it", async () => {
    const h = await later();
    const go = h.fake.hold(/token/);
    const first = h.ask("watch_recharge");
    await new Promise((r) => setTimeout(r, 20));
    const second = h.ask("watch_recharge");
    await new Promise((r) => setTimeout(r, 20));
    go();
    for (const text of await Promise.all([first, second])) expect(text).toContain("of 6");
    expect(h.fake.renewals).toBe(1);
  });
  test("at most four requests at once", async () => {
    const h = await later({}, 1);
    await Promise.all([h.ask("watch_sleep", { from: "2026-12-01" }), h.ask("watch_activity", { from: "2026-12-01" })]);
    expect(h.fake.mostAtOnce).toBeLessThanOrEqual(4);
  });
});
