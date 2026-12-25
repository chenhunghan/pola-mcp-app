import { expect, test } from "vitest";
import { probe } from "../src/probe.js";
import { shapeOf } from "../src/shape.js";
import { PROFILES } from "./emulator/person.js";
import { here } from "./support/here.js";

async function run(h: Awaited<ReturnType<typeof here>>) {
  h.fake.heard = [];
  const lines: string[] = [];
  const fine = await probe(h.polar, (line) => lines.push(line));
  return { fine, text: lines.join("\n") };
}
/** All values that the person has at the imitation, as texts */
function values(data: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(data)) for (const v of data) values(v, found);
  else if (typeof data === "object" && data !== null) for (const v of Object.values(data)) values(v, found);
  else if (typeof data === "string" || typeof data === "number") found.add(String(data));
  return found;
}

test.each(PROFILES)("prints none of the values of a watch that is %s, in few requests, one at a time", async (profile) => {
  const h = await here({ profile });
  const { fine, text } = await run(h);
  expect(fine, text).toBe(true);
  expect(h.fake.heard.length).toBeLessThanOrEqual(90);
  expect(h.fake.mostAtOnce).toBe(1);
  // What the program itself says: how many, how long ago, status numbers, and dates made of zeros
  for (const value of values(h.fake["person"]())) if (value.length > 3 && /[^0:]/.test(value) && !["true", "automatic"].includes(value)) expect(text, value).not.toContain(value);
  expect(text).not.toMatch(/20\d\d-|[1-9]\d:\d\d|SLEPT|RATING_|Running|“/);
  expect(text).not.toMatch(/mail|motto|consent|club|nick|street|basicInfo|contactInformation|\bsex\b/i);
  const signIn = h.store.get("signIn")!;
  for (const secret of [signIn.access, signIn.refresh, signIn.client.id, signIn.client.secret]) expect(text).not.toContain(secret);
});

test("finds what the imitation does", async () => {
  const { text } = await run(await here());
  expect(text).toContain("a new refresh token, and an access token for about 12 hours");
  expect(text).toContain("yes, 17 of our 17");
  expect(text).toContain("[workouts, plain days] status 400\n[workouts, date and time] status 200\n[sleep, the same day twice] status 400");
  expect(text).toMatch(/\[activity, up to the day of the newest\] status 200\n=> the end day is included: yes/);
  expect(text).toMatch(/\[sleep, up to the day of the newest\] status 200\n=> the end day is included: no/);
  expect(text).toContain("intervals are milliseconds: always, always. A level from 1 to 6: always");
  expect(text).toContain("[plans, fromDate and toDate] status 400");
  expect(text).toContain("[the diary, plain days] status 400");
  expect(text).toContain("most beats are good enough to compute from: always\n=> the times of beats go up: always");
  expect(text).toMatch(/\[a route\] status 200(.|\n)*=> records: with heights: yes/);
  expect(text).toMatch(/\[the profile\] status 200\n {2}fields\n {4}physicalInformation: fields\n(.|\n)* {4}localizationSettings: fields/);
  for (const name of ["syncs", "faults", "subscriptions", "sport profiles", "saved workouts"]) expect(text, name).toMatch(new RegExp(`\\[${name}\\] status 200\\n(?:(?!=>)[^\\n]*\\n)*=> records: (one|a few)`));
  expect(text).toContain("trainingLoad is the cardio load: always");
  expect(text).toContain("two devices on one day: no");
  expect((await run(await here({ profile: "two" }))).text).toContain("two devices on one day: yes");
  const same = await here();
  same.fake.renewal = "same";
  expect((await run(same)).text).toContain("the same refresh token, or none");
});

test("stops when Polar asks to wait, or doesn't answer, and never shows its words", async () => {
  const busy = await here();
  busy.fake.instead = (r) => (r.path.includes("sleeps") ? { status: 429, body: "about somebody", headers: { "Retry-After": "60" } } : undefined);
  const one = await run(busy);
  expect(one).toMatchObject({ fine: false, text: expect.stringMatching(/Stopped: Polar asks to wait\. It says for how long: yes/) });
  expect(one.text).not.toContain("somebody");
  const silent = await here();
  silent.fake.instead = (r) => (r.path.startsWith("/v4") ? "silence" : undefined);
  expect((await run(silent)).text).toContain("Stopped: Polar doesn't answer");
  expect(silent.fake.asked).toBe(3);
  const odd = await here();
  odd.fake.instead = (r) => (r.path.includes("tests") ? { status: 200, body: '{"private name": 1}' } : undefined);
  const { text } = await run(odd);
  expect(text).toMatch(/\[tests\] status 200\n {2}fields\n {4}\?: number\n=> records: not understood \(an answer without data\)/);
});

test("a shape has no values, and covers names that aren't Polar's", () => {
  expect(shapeOf([{ sleepDate: "2026-12-25", Zorblax: 5, sleepRating: "SLEEP_RATING_SLEPT_WELL", asleepDuration: "28800s", id: "1234" }])).toEqual(["  list of one: fields", '    sleepDate: date "0000-00-00"', "    ?: number", "    sleepRating: code", "    asleepDuration: text: seconds", "    id: text: number"]);
});
