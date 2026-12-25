/** The imitation itself: that it has the rules which docs/polar.md lists. A program that breaks one must fail against it. */
import { describe, expect, test } from "vitest";
import { exchange, pageOf, renew } from "../../src/polar/auth.js";
import { KINDS, scopesOf } from "../../src/polar/names.js";
import { BACK, FRIDAY } from "../support/here.js";
import { FakePolar } from "./polar.js";

async function signedIn(more: (fake: FakePolar) => void = () => undefined) {
  const fake = new FakePolar();
  fake.now = () => FRIDAY;
  more(fake);
  const client = fake.register(BACK);
  const back = new URL(fake.allowAt(pageOf(client, BACK, "s", scopesOf(KINDS))));
  const code = back.searchParams.get("code")!;
  const tokens = await exchange(fake.send, client, code, BACK, () => FRIDAY);
  const get = async (path: string, access = tokens.access) => {
    const { status, body } = await fake.send({ method: "GET", url: new URL(`https://www.polaraccesslink.com/v4/data${path}`), headers: { Authorization: `Bearer ${access}` }, ms: 1000 });
    return { status, body: status === 200 ? JSON.parse(body) : undefined };
  };
  return { fake, client, code, tokens, get };
}

describe("dates, as strict as the real one", () => {
  const T = "T00:00:00";
  test.each([
    ["/training-sessions/list?from=2026-12-01&to=2026-12-10", 400],
    [`/training-sessions/list?from=2026-12-01${T}Z&to=2026-12-10${T}Z`, 400],
    [`/training-sessions/list?from=2026-12-01${T}&to=2026-12-10${T}`, 200],
    [`/training-sessions/list?from=2026-09-01${T}&to=2026-12-10${T}`, 400],
    [`/training-sessions/list?from=2026-12-01${T}&to=2026-12-03${T}&features=laps`, 400],
    ["/sleeps?from=2026-12-01&to=2026-12-01", 400],
    ["/sleeps?from=2026-12-01&to=2026-12-31", 200],
    ["/sleeps?from=2026-12-01&to=2027-01-01", 400],
    ["/sleeps?from=2026-12-01&to=2026-12-03&features=sleep-result", 400],
    ["/sleeps?from=2026-12-01&to=2026-12-02&features=sleep-result,sleep-score", 400],
    ["/nightly-recharge-results?from=2026-11-27&to=2026-12-25", 200],
    ["/nightly-recharge-results?from=2026-11-26&to=2026-12-25", 400],
    ["/activity/list?from=2026-12-01&to=2026-12-03&features=samples", 400],
    ["/continuous-samples?from=2026-12-01&to=2026-12-02&features=heart-rate-samples", 200],
    ["/training-target/calendar-targets?fromDate=2026-12-01&toDate=2026-12-20", 400],
    ["/calendar/list?from=2026-12-01&to=2026-12-20&features=weight", 400],
    [`/calendar/list?from=2026-12-01${T}&to=2026-12-20${T}&features=weight&features=notes`, 200],
    [`/calendar/list?from=2026-09-01${T}&to=2026-12-20${T}&features=weight`, 400],
    ["/user/profile", 404],
  ])("%s gives %i", async (path, status) => {
    expect((await (await signedIn()).get(path)).status).toBe(status);
  });

  test("activity includes the end day, the others don't", async () => {
    const { get } = await signedIn();
    const active = (await get("/activity/list?from=2026-12-01&to=2026-12-03")).body;
    expect(active.activities.activityDays.map((d: { date: string }) => d.date).toSorted()).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    const nights = (await get("/sleeps?from=2026-12-01&to=2026-12-03")).body;
    expect(nights.nightSleeps.map((d: { sleepDate: string }) => d.sleepDate).toSorted()).toEqual(["2026-12-01", "2026-12-02"]);
  });
  test("nothing is {}", async () => {
    const { get } = await signedIn((f) => (f.profile = "old"));
    expect((await get("/sleeps?from=2026-12-01&to=2026-12-03")).body).toEqual({});
  });
});

describe("sign-in", () => {
  test("a second use of a code ends all of its tokens", async () => {
    const { fake, client, code, get } = await signedIn();
    await expect(exchange(fake.send, client, code, BACK, fake.now)).rejects.toMatchObject({ why: "grant" });
    expect((await get("/sports/list")).status).toBe(401);
  });
  test("the wrong secret, and another return address", async () => {
    const { fake, client } = await signedIn();
    await expect(exchange(fake.send, { ...client, secret: "no" }, "x", BACK, fake.now)).rejects.toMatchObject({ why: "client" });
    expect(() => fake.allowAt(pageOf(client, `${BACK}/`, "s", scopesOf(KINDS)))).toThrow("address");
  });
  test("an old refresh token is dead, unless a switch says otherwise", async () => {
    const { fake, client, tokens } = await signedIn();
    const next = await renew(fake.send, client, tokens.refresh, fake.now);
    expect(next.refresh).not.toBe(tokens.refresh);
    await expect(renew(fake.send, client, tokens.refresh, fake.now)).rejects.toMatchObject({ why: "grant" });
    fake.renewal = "none";
    expect((await renew(fake.send, client, next.refresh, fake.now)).refresh).toBe(next.refresh);
  });
  test("what the person left out is refused", async () => {
    const fake = new FakePolar();
    const client = fake.register(BACK);
    const back = new URL(fake.allowAt(pageOf(client, BACK, "s", scopesOf(KINDS)), { without: ["sleep:read"] }));
    const tokens = await exchange(fake.send, client, back.searchParams.get("code")!, BACK, Date.now);
    expect(tokens.scopes).not.toContain("sleep:read");
    const { status } = await fake.send({ method: "GET", url: new URL("https://www.polaraccesslink.com/v4/data/sleeps?from=2026-12-01&to=2026-12-03"), headers: { Authorization: `Bearer ${tokens.access}` }, ms: 1000 });
    expect(status).toBe(403);
  });
});
