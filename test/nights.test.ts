/** Polar keeps one sleep for each day, counted from 18:00 to 18:00. So an evening sleep can stand where the night should. */
import { describe, expect, test } from "vitest";
import { activity, dataOf, momentOf, night, withOffset } from "./emulator/person.js";
import { type Here, here } from "./support/here.js";

const ZONE = "Europe/Helsinki";
/** Saturday morning, after a long night whose record hasn't come */
const SATURDAY = Date.parse("2026-12-26T10:00:00+02:00");
const TODAY = "2026-12-26";
type Json = Record<string, any>;

/** A sleep with its own days, as Polar gives one without stages */
function sleep(day: string, from: [string, string], to: [string, string], stages = false): Json {
  const one = night(day, 1, ZONE);
  const [start, end] = [momentOf(...from, ZONE), momentOf(...to, ZONE)];
  Object.assign(one["sleepResult"].hypnogram, { sleepStart: withOffset(start, ZONE), sleepEnd: withOffset(end, ZONE) });
  Object.assign(one["sleepEvaluation"], { asleepDuration: `${(end - start) / 1000 - 300}s`, interruptions: { totalDuration: "300s", totalCount: 4, longCount: 0 } });
  if (!stages) {
    one["sleepEvaluation"].phaseDurations = { wake: "300s", rem: "0s", light: "0s", deep: "0s", unknown: "0s" };
    one["sleepScore"] = null;
  }
  return one;
}
const EVENING = () => sleep(TODAY, ["2026-12-25", "17:05:00"], ["2026-12-25", "20:50:00"]);
async function having(newest: Json[], change: (data: ReturnType<typeof dataOf>) => void = () => undefined): Promise<Here> {
  const h = await here({ now: SATURDAY });
  h.fake.data = dataOf("full", SATURDAY, ZONE);
  h.fake.data.sleeps = [...newest, ...h.fake.data.sleeps.filter((n) => n["sleepDate"] !== TODAY)];
  change(h.fake.data);
  return h;
}

describe("an evening sleep that Polar counts to the next day", () => {
  test("isn't told as the night, and has its own date", async () => {
    const text = await (await having([EVENING()])).ask("watch_sleep");
    expect(text).toMatch(/^Night to Saturday 26 December: Polar has no record of this night yet\.\nBy the watch's activity/);
    expect(text).toContain("A sleep outside the night, which Polar counts to this day: asleep 3 h 40 min, in bed 25 Dec 17:05 – 20:50 (3 h 45 min).");
  });
  test("what the activity knows of the night is said", async () => {
    const h = await having([EVENING()]);
    // 0:00 to 6:50 in the imitation
    for (const args of [undefined, { from: TODAY, to: TODAY }, { from: "2026-12-24", to: TODAY }]) expect(await h.ask("watch_sleep", args), JSON.stringify(args)).toContain("By the watch's activity the person was asleep for about 6 h 50 min between midnight and noon on 26 Dec, so the night's record may still come.");
  });
  test("activity that fails or isn't allowed takes nothing away", async () => {
    const h = await having([EVENING()]);
    h.fake.instead = (r) => (/activity/.test(r.path) ? { status: 403 } : undefined);
    const text = await h.ask("watch_sleep");
    expect(text).toContain("Polar has no record of this night yet.");
    expect(text).not.toContain("By the watch's activity");
  });
  test("sleep after noon isn't the night's, and a day without any says nothing", async () => {
    const h = await having([EVENING()], (d) => {
      const one = activity(TODAY, 0, ZONE, SATURDAY + 6 * 3_600_000);
      one["activitiesPerDevice"][0].activitySamples[0].activityInfos = [{ activityClass: "ACTIVITY_CLASS_SEDENTARY", time: "00:00:00" }, { activityClass: "ACTIVITY_CLASS_SLEEP", time: "13:00:00" }];
      d.activity = [one];
    });
    h.clock.now = Date.parse("2026-12-26T16:00:00+02:00");
    expect(await h.ask("watch_sleep")).not.toContain("By the watch's activity");
  });
  test("isn't in the averages", async () => {
    const h = await having([EVENING()], (d) => d.sleeps.slice(1, 3).forEach((n, i) => (n["sleepEvaluation"].asleepDuration = i ? "25200s" : "28800s")));
    const text = await h.ask("watch_sleep", { from: "2026-12-24", to: TODAY });
    expect(text).toContain("26 Dec: no record of the night yet. Outside the night: asleep 3 h 40 min, in bed 25 Dec 17:05 – 20:50 (3 h 45 min).");
    expect(text).toContain("Average: asleep 7 h 30 min (2 nights)");
    expect(await h.ask("watch_overview", { days: 7 })).toMatch(/Average: asleep .* \(6 nights\)/);
  });
  test("the overview says the same", async () => {
    const h = await having([EVENING()]);
    const text = await h.ask("watch_overview");
    expect(text).toContain("Sleep: no record of the night yet. Outside the night: asleep 3 h 40 min, in bed 25 Dec 17:05 – 20:50 (3 h 45 min).");
    expect(text).toContain("asleep for about 6 h 50 min between midnight and noon on 26 Dec");
  });
  test("with a night, or one that couldn't be loaded, the activity isn't brought in", async () => {
    const h = await here({ now: SATURDAY });
    const ask = async () => [await h.ask("watch_sleep", { from: "2026-12-24", to: TODAY }), await h.ask("watch_overview")].join("\n");
    expect(await ask()).not.toContain("By the watch's activity");
    h.fake.instead = (r) => (/sleeps/.test(r.path) && r.query.has("features") && r.query.get("from") === TODAY ? { status: 500 } : undefined);
    const week = [await h.ask("watch_sleep", { from: "2026-12-24", to: TODAY }), await h.ask("watch_overview", { days: 7 })].join("\n");
    expect(week.match(/Couldn't be loaded: 26 Dec\./g)).toHaveLength(2);
    expect(week).not.toContain("By the watch's activity");
  });
  test("a day that's over doesn't promise a record", async () => {
    const h = await having([EVENING()]);
    h.clock.now += 5 * 86_400_000;
    const text = await h.ask("watch_sleep", { from: TODAY, to: TODAY });
    expect(text).toMatch(/Polar has no record of this night\./);
    expect(text).toMatch(/asleep for about 6 h 50 min between midnight and noon on 26 Dec\./);
    expect(await h.ask("watch_sleep", { from: "2026-12-25", to: TODAY })).toContain("26 Dec: no record of the night. Outside the night: asleep 3 h 40 min");
  });
  test("when the day has a record that can't be read, that may be the night", async () => {
    const h = await having([EVENING()]);
    const give = h.fake.answer.bind(h.fake);
    h.fake.answer = async (r) => {
      const reply = await give(r);
      if (typeof reply === "string" || !/sleeps/.test(r.path) || !r.query.has("features")) return reply;
      const body = JSON.parse(reply.body ?? "{}");
      body.nightSleeps.push({ a: 1 });
      return { ...reply, body: JSON.stringify(body) };
    };
    for (const [tool, args, says] of [["watch_sleep", undefined, "Polar has no record of this night that could be read."], ["watch_sleep", { from: "2026-12-25", to: TODAY }, "no record of the night that could be read. Outside the night: asleep"], ["watch_overview", undefined, "no record of the night that could be read. Outside the night: asleep"]] as [string, Json | undefined, string][]) {
      const text = await h.ask(tool, args);
      expect(text, tool).toContain(says);
      expect(text, tool).toContain("between midnight and noon on 26 Dec.");
      expect(text, tool).not.toContain("may still come");
    }
  });
});

describe("which sleep is the night", () => {
  const isNight = (text: string) => !/no record of th/.test(text);
  test.each<[string, Json, boolean]>([
    ["an evening sleep that ended late", sleep(TODAY, ["2026-12-25", "18:30:00"], ["2026-12-25", "22:40:00"]), false],
    ["a nap in the afternoon", sleep(TODAY, [TODAY, "13:00:00"], [TODAY, "14:30:00"]), false],
    ["a short night after midnight", sleep(TODAY, [TODAY, "02:00:00"], [TODAY, "06:00:00"]), true],
    ["a night that began in the evening", sleep(TODAY, ["2026-12-25", "20:30:00"], [TODAY, "00:20:00"]), true],
    ["the day's sleep of somebody who works at night", sleep(TODAY, [TODAY, "09:10:00"], [TODAY, "16:30:00"]), true],
    ["the same, over 18:00", sleep(TODAY, ["2026-12-25", "12:00:00"], ["2026-12-25", "19:00:00"]), true],
  ])("%s", async (_, one, expected) => {
    const h = await having([one]);
    h.clock.now = Date.parse("2026-12-26T18:00:00+02:00");
    for (const tool of ["watch_sleep", "watch_overview"]) expect(isNight(await h.ask(tool)), await h.ask(tool)).toBe(expected);
  });
  test("a long sleep on a journey, short by the clock, is the night", async () => {
    const one = sleep(TODAY, [TODAY, "09:00:00"], [TODAY, "13:00:00"]);
    // 11 hours: the watch went from Tokyo's time to Helsinki's
    one["sleepResult"].hypnogram.sleepStart = `${TODAY}T09:00:00.000+09:00`;
    const h = await having([one]);
    h.clock.now = Date.parse("2026-12-26T18:00:00+02:00");
    for (const tool of ["watch_sleep", "watch_overview"]) {
      const text = await h.ask(tool);
      expect(isNight(text), tool).toBe(true);
      expect(text, tool).toContain("in bed 26 Dec 9:00 – 13:00 (11 h)");
    }
  });
  test("a nap that's longer than a short night doesn't take its place", async () => {
    const h = await having([sleep(TODAY, [TODAY, "13:00:00"], [TODAY, "17:00:00"]), sleep(TODAY, [TODAY, "03:00:00"], [TODAY, "06:00:00"])]);
    h.clock.now = Date.parse("2026-12-26T18:00:00+02:00");
    expect(await h.ask("watch_sleep")).toMatch(/^Night to Saturday 26 December: asleep 2 h 55 min(.|\n)*A sleep outside the night, which Polar counts to this day: asleep 3 h 55 min/);
    expect(await h.ask("watch_sleep", { from: "2026-12-25", to: TODAY })).toMatch(/26 Dec: asleep 2 h 55 min.*\n26 Dec, outside the night: asleep 3 h 55 min/);
    expect(await h.ask("watch_overview")).toContain("Sleep: asleep 2 h 55 min");
  });
});

describe("a night says what its numbers are", () => {
  test("both days, the time in bed as the Flow app shows it, and the time asleep", async () => {
    const h = await having([sleep(TODAY, ["2026-12-25", "21:10:00"], [TODAY, "09:05:00"], true)]);
    for (const args of [undefined, { from: "2026-12-25", to: TODAY }]) expect(await h.ask("watch_sleep", args)).toContain("asleep 11 h 50 min, in bed 25 Dec 21:10 – 26 Dec 9:05 (11 h 55 min)");
    expect(await h.ask("watch_overview")).toContain("in bed 25 Dec 21:10 – 26 Dec 9:05 (11 h 55 min)");
  });
  test("a part without stages is named", async () => {
    const one = sleep(TODAY, ["2026-12-25", "21:10:00"], [TODAY, "09:05:00"], true);
    one["sleepEvaluation"].phaseDurations.unknown = "5400s";
    expect(await (await having([one])).ask("watch_sleep")).toMatch(/Light .*, stage not known 1 h 30 min, awake/);
  });
  test("a sleep whose stages are all unknown isn't told as one without any", async () => {
    for (const none of ["0s", null]) {
      const one = sleep(TODAY, ["2026-12-25", "21:10:00"], [TODAY, "09:05:00"], true);
      one["sleepEvaluation"].phaseDurations = { wake: "300s", rem: none, light: none, deep: none, unknown: "5400s" };
      const text = await (await having([one])).ask("watch_sleep");
      expect(text).toContain("\nStage not known 1 h 30 min, awake 5 min in 4 interruptions.");
      expect(text).not.toMatch(/gave no stages|Light|(?<!\d)0 min/);
    }
  });
  test("no sleep at all at Polar: the activity helps there too", async () => {
    const h = await having([], (d) => (d.sleeps = []));
    for (const [tool, none] of [["watch_sleep", "Polar has no sleep in the last 29 days."], ["watch_overview", "Sleep: none in the last 29 days."]] as const) {
      const text = await h.ask(tool);
      expect(text, tool).toContain(none);
      expect(text, tool).toContain("asleep for about 6 h 50 min between midnight and noon on 26 Dec");
    }
  });
  test("what's missing of last night comes first, and then the older night", async () => {
    const h = await having([]);
    const activity = "By the watch's activity the person was asleep for about 6 h 50 min between midnight and noon on 26 Dec, so the night's record may still come.";
    const text = await h.ask("watch_sleep");
    expect(text.split("\n").slice(0, 2)).toEqual(["There's no record of the night to 26 December yet. The newest before it is for 25 December.", activity]);
    expect(text.split("\n")[2]).toMatch(/^Night to Friday 25 December: asleep /);
    expect(await h.ask("watch_overview")).toContain("Sleep: no record of the night to 26 Dec yet, the newest before it is for 25 Dec.");
    // The same with a record in the list that can't be read: it may be last night's
    const give = h.fake.answer.bind(h.fake);
    h.fake.answer = async (r) => {
      const reply = await give(r);
      if (typeof reply === "string" || !/sleeps/.test(r.path) || r.query.has("features")) return reply;
      const body = JSON.parse(reply.body ?? "{}");
      body.nightSleeps.push({ a: 1 });
      return { ...reply, body: JSON.stringify(body) };
    };
    const odd = await h.ask("watch_sleep");
    expect(odd.split("\n").slice(0, 2)).toEqual(["There's no record of the night to 26 December that could be read. The newest before it is for 25 December.", activity.replace(", so the night's record may still come", "")]);
    expect(odd.split("\n")[2]).toMatch(/^Night to Friday 25 December: asleep /);
    expect(await h.ask("watch_overview")).toContain("Sleep: no record of the night to 26 Dec that could be read, the newest before it is for 25 Dec.");
  });
  test.each<[string, () => Json[], string]>([
    ["no record", () => [], "no record of the night yet."],
    ["only an evening sleep", () => [EVENING()], "no record of the night yet. Outside the night: asleep 3 h 40 min, in bed 25 Dec 17:05 – 20:50 (3 h 45 min)."],
  ])("nights up to today, with %s for today: that comes first, and once", async (_, newest, says) => {
    const h = await having(newest());
    const range = (await h.ask("watch_sleep", { from: "2026-12-24", to: TODAY })).split("\n");
    expect(range[1]).toBe(`26 Dec: ${says}`);
    expect(range[2]).toMatch(/^By the watch's activity .* on 26 Dec/);
    expect(range[3]).toMatch(/^25 Dec: asleep/);
    expect(range.join("\n")).not.toContain("None recorded");
    const week = (await h.ask("watch_overview", { days: 7 })).split("\n");
    expect(week[1]).toMatch(/no record of the night/);
    expect(week[2]).toMatch(/^By the watch's activity .* on 26 Dec/);
    expect(week[3]).toMatch(/^Night to 25 Dec: asleep/);
  });
  test("a night whose details can't be read says so, before the older ones", async () => {
    const h = await having([night(TODAY, 1, ZONE)]);
    h.fake.instead = (r) => (/sleeps/.test(r.path) && r.query.has("features") && r.query.get("from") === TODAY ? { status: 200, body: JSON.stringify({ nightSleeps: [night("2026-12-27", 1, ZONE), { a: 1 }] }) } : undefined);
    expect(await h.ask("watch_sleep")).toMatch(/^Night to Saturday 26 December: nothing that could be read\./);
    expect((await h.ask("watch_sleep", { from: "2026-12-24", to: TODAY })).split("\n")[1]).toBe("26 Dec: nothing that could be read.");
    expect(await h.ask("watch_overview")).toContain("Sleep: nothing that could be read.");
  });
  test("a record of the list that can't be read may be last night's", async () => {
    const h = await having([EVENING()]);
    const give = h.fake.answer.bind(h.fake);
    h.fake.answer = async (r) => {
      const reply = await give(r);
      if (typeof reply === "string" || !/sleeps/.test(r.path) || r.query.has("features")) return reply;
      const body = JSON.parse(reply.body ?? "{}");
      body.nightSleeps.push({ a: 1 });
      return { ...reply, body: JSON.stringify(body) };
    };
    for (const [tool, args] of [["watch_sleep", { from: "2026-12-25", to: TODAY }], ["watch_overview"], ["watch_overview", { days: 7 }]] as [string, Json?][]) expect(await h.ask(tool, args), tool).toMatch(/: no record of the night that could be read\. Outside the night: asleep/);
  });
  test("a sleep of this evening that can't be loaded doesn't take last night away", async () => {
    const h = await having([sleep("2026-12-27", [TODAY, "17:00:00"], [TODAY, "18:45:00"]), night(TODAY, 1, ZONE)]);
    h.clock.now = Date.parse("2026-12-26T21:00:00+02:00");
    h.fake.instead = (r) => (/sleeps/.test(r.path) && r.query.has("features") && r.query.get("from") === "2026-12-27" ? { status: 500 } : undefined);
    expect(await h.ask("watch_sleep")).toMatch(/^Night to Saturday 26 December: asleep (.|\n)*\nCouldn't be loaded: 27 Dec\. Polar has a problem/);
  });
  test("nights without a record are counted, also when there's another sleep on their day", async () => {
    const count = async (h: Here) => (await h.ask("watch_overview", { days: 7 })).match(/Nights without a record: .*/)?.[0];
    expect(await count(await having([]))).toBe("Nights without a record: 1 of 7.");
    expect(await count(await having([EVENING()]))).toBe("Nights without a record: 1 of 7.");
  });
  test("a sleep of this evening, which Polar counts to tomorrow, doesn't hide last night", async () => {
    const nap = sleep("2026-12-27", [TODAY, "17:00:00"], [TODAY, "18:45:00"]);
    const says = "asleep 1 h 40 min, in bed 26 Dec 17:00 – 18:45 (1 h 45 min)";
    const there = await having([nap, night(TODAY, 1, ZONE)]);
    there.clock.now = Date.parse("2026-12-26T21:00:00+02:00");
    expect(await there.ask("watch_sleep")).toMatch(/^Night to Saturday 26 December: asleep (.|\n)*Night to Sunday 27 December: Polar has no record of this night yet\./);
    expect(await there.ask("watch_sleep")).toContain(says);
    expect(await there.ask("watch_overview")).not.toContain("no record of the night to 26 Dec");
    expect(await there.ask("watch_overview", { days: 7 })).not.toContain("Nights without a record");
    const missing = await having([nap]);
    missing.clock.now = there.clock.now;
    expect(await missing.ask("watch_sleep")).toMatch(/^There's no record of the night to 26 December yet\. The newest before it is for 25 December\.\nBy the watch's activity .*\nNight to Friday 25 December: asleep (.|\n)*asleep 1 h 40 min/);
    const morning = await missing.ask("watch_overview");
    expect(morning).toContain("Sleep: no record of the night to 26 Dec yet, the newest before it is for 25 Dec.");
    expect(morning).toContain(`Night to 27 Dec, outside the night: ${says}.`);
    expect(morning).toMatch(/Night to 25 Dec: asleep/);
    // Tomorrow's night isn't missing: it's still to come
    expect(await missing.ask("watch_sleep", { from: "2026-12-25", to: "2026-12-27" })).toMatch(/\n26 Dec: no record of the night yet\.\nBy the watch's activity .*\n27 Dec, outside the night: asleep 1 h 40 min.*\n25 Dec: asleep/);
    // Last night first, also when it's there
    expect(await there.ask("watch_sleep", { from: "2026-12-25", to: "2026-12-27" })).toMatch(/\n26 Dec: asleep .*\n27 Dec, outside the night: .*\n25 Dec: asleep/);
    expect(await there.ask("watch_overview")).toMatch(/\nSleep: asleep .*\nNight to 27 Dec, outside the night: /);
    expect(await missing.ask("watch_sleep", { from: TODAY })).toContain("\n26 Dec: no record of the night yet.");
    const only = await having([nap], (d) => (d.sleeps = [nap]));
    only.clock.now = there.clock.now;
    only.fake.heard = [];
    expect(await only.ask("watch_sleep")).toMatch(/^There's no record of the night to 26 December yet\.\nBy the watch's activity .* on 26 Dec, .*\nNight to Sunday 27 December: (.|\n)*asleep 1 h 40 min/);
    expect(only.fake.heard.filter((r) => /activity/.test(r.path)).map((r) => r.query.get("from"))).toEqual([TODAY]);
    expect(await only.ask("watch_overview")).toContain("Sleep: no record of the night to 26 Dec yet.");
    expect(await missing.ask("watch_overview", { days: 7 })).toContain("Nights without a record: 1 of 7.");
    // A traveller's watch can be a day ahead: that one is the newest night
    const ahead = await having([sleep("2026-12-27", [TODAY, "19:00:00"], ["2026-12-27", "02:00:00"]), night(TODAY, 1, ZONE)]);
    ahead.clock.now = Date.parse("2026-12-26T21:00:00+02:00");
    expect(await ahead.ask("watch_sleep")).toMatch(/^Night to Sunday 27 December: asleep 6 h 55 min/);
    // An older night, shown because the week has none, isn't in the week's average
    ahead.fake.data!.sleeps = ahead.fake.data!.sleeps.filter((n) => n["sleepDate"] > TODAY || n["sleepDate"] < "2026-12-15");
    const week = await ahead.ask("watch_overview", { days: 7 });
    expect(week).toMatch(/Night to 27 Dec: asleep(.|\n)*Night to 14 Dec: asleep/);
    expect(week).not.toContain("Average");
  });
  test("the overview asks once for today's activity, for the steps and the night", async () => {
    for (const change of [(d: ReturnType<typeof dataOf>) => void (d.sleeps = []), () => undefined]) {
      const h = await having([], change);
      h.fake.heard = [];
      expect(await h.ask("watch_overview")).toMatch(/By the watch's activity(.|\n)*so far today/);
      expect(h.fake.heard.filter((r) => /activity/.test(r.path) && r.query.get("from") === TODAY)).toHaveLength(1);
    }
  });
  test("a limit that only the activity meets doesn't take the newest night away", async () => {
    const h = await having([]);
    h.fake.instead = (r) => (/activity/.test(r.path) ? { status: 429 } : undefined);
    const text = await h.ask("watch_sleep");
    expect(text).toMatch(/^There's no record of the night to 26 December yet\. The newest before it is for 25 December\.\nNight to Friday 25 December: asleep /);
    expect(text).not.toContain("By the watch's activity");
  });
  test("no record at all today: the activity helps there too", async () => {
    const h = await having([]);
    for (const [tool, args] of [["watch_sleep"], ["watch_sleep", { from: TODAY, to: TODAY }], ["watch_sleep", { from: "2026-12-24", to: TODAY }], ["watch_overview"]] as [string, Json?][]) expect(await h.ask(tool, args), `${tool} ${JSON.stringify(args)}`).toContain("asleep for about 6 h 50 min between midnight and noon on 26 Dec");
  });
});

test("an ANS charge of 0 without HRV and result is one that wasn't measured", async () => {
  const h = await having([], (d) => {
    Object.assign(d.recharges[0]!, { ansStatus: 0, recoveryIndicator: 0, meanNightlyRecoveryRmssd: 0 });
    Object.assign(d.recharges[1]!, { ansStatus: 0 });
  });
  const text = await h.ask("watch_recharge", { from: "2026-12-25", to: TODAY });
  expect(text).toMatch(/26 Dec: result not known\. Pulse/);
  expect(text).toMatch(/25 Dec: .*ANS charge 0\.0/);
});
