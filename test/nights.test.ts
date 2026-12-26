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
    expect(text).toMatch(/^Night to Saturday 26 December: Polar has no night's sleep for it yet\./);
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
    expect(text).toContain("no night's sleep for it yet");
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
    expect(text).toContain("26 Dec: no night's sleep. Outside the night: asleep 3 h 40 min, in bed 25 Dec 17:05 – 20:50 (3 h 45 min).");
    expect(text).toContain("Average: asleep 7 h 30 min (2 nights)");
    expect(await h.ask("watch_overview", { days: 7 })).toMatch(/Average: asleep .* \(6 nights\)/);
  });
  test("the overview says the same", async () => {
    const h = await having([EVENING()]);
    const text = await h.ask("watch_overview");
    expect(text).toContain("Sleep: no night's sleep. Outside the night: asleep 3 h 40 min, in bed 25 Dec 17:05 – 20:50 (3 h 45 min).");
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
    expect(text).toMatch(/Polar has no night's sleep for it\./);
    expect(text).toMatch(/asleep for about 6 h 50 min between midnight and noon on 26 Dec\./);
  });
});

describe("which sleep is the night", () => {
  const isNight = (text: string) => !/night's sleep/.test(text);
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
  test("a limit that only the activity meets doesn't take the newest night away", async () => {
    const h = await having([]);
    h.fake.instead = (r) => (/activity/.test(r.path) ? { status: 429 } : undefined);
    const text = await h.ask("watch_sleep");
    expect(text).toMatch(/^Night to Friday 25 December: asleep /);
    expect(text).toContain("There's no night to 26 December yet: this is the newest at Polar.");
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
