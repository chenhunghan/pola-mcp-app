import { describe, expect, test } from "vitest";
import { addDays, daysOf, isDay, localOf, longDay, mondayOf, periodOf, shortSpan, startOf, windows } from "../src/days.js";
import { clockLength, distance, fixed, length, signed } from "../src/say.js";
import { dataOf, momentOf, night, workout } from "./emulator/person.js";
import { here } from "./support/here.js";

const HELSINKI = "Europe/Helsinki";
const at = (time: string) => Date.parse(time);

describe("today is the person's", () => {
  test.each([
    ["2026-12-31T23:30:00+02:00", "2026-12-31"],
    ["2027-01-01T00:30:00+02:00", "2027-01-01"],
    ["2026-07-31T23:30:00+03:00", "2026-07-31"],
    ["2026-08-01T00:30:00+03:00", "2026-08-01"],
    ["2027-03-01T00:30:00+02:00", "2027-03-01"],
    ["2028-02-29T23:30:00+02:00", "2028-02-29"],
  ])("%s", async (now, day) => {
    expect(localOf(at(now), HELSINKI).day).toBe(day);
    const h = await here({ now: at(now) });
    expect(await h.ask("watch_overview")).toContain(`${longDay(day, day)} ${day.slice(0, 4)}`);
    expect(await h.ask("watch_activity")).not.toContain("wrong");
  });
});

test("the clock changes", () => {
  // Spring: the 29th of March 2026 has 23 hours. Autumn: the 25th of October has 25
  expect(startOf("2026-03-30", HELSINKI) - startOf("2026-03-29", HELSINKI)).toBe(23 * 3_600_000);
  expect(startOf("2026-10-26", HELSINKI) - startOf("2026-10-25", HELSINKI)).toBe(25 * 3_600_000);
  expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
  // There the day begins at 1:00
  expect(localOf(startOf("2026-09-06", "America/Santiago"), "America/Santiago")).toEqual({ day: "2026-09-06", clock: "1:00" });
  expect(startOf("2026-12-25", "Asia/Kolkata")).toBe(at("2026-12-25T00:00:00+05:30"));
});
test("days and weeks", () => {
  expect(isDay("2026-02-29")).toBe(false);
  expect(isDay("2028-02-29")).toBe(true);
  expect(mondayOf("2026-12-27")).toBe("2026-12-21");
  expect(mondayOf("2026-12-21")).toBe("2026-12-21");
  expect(daysOf({ from: "2026-12-30", to: "2027-01-01" })).toEqual(["2027-01-01", "2026-12-31", "2026-12-30"]);
  expect(shortSpan({ from: "2026-12-28", to: "2027-01-03" }, "2027-01-05")).toBe("28 Dec 2026 – 3 Jan");
});
test("what was asked for", () => {
  const o = { usual: 7, most: 28 };
  expect(periodOf({}, "2026-12-25", o)).toEqual({ from: "2026-12-19", to: "2026-12-25", last: "2026-12-26" });
  expect(periodOf({ from: "", to: null }, "2026-12-25", o).from).toBe("2026-12-19");
  expect(periodOf({ from: "2026-12-01", to: "2026-12-28" }, "2027-01-05", o)).toEqual({ from: "2026-12-01", to: "2026-12-28", last: "2026-12-28" });
  expect(() => periodOf({ from: "2026-12-01", to: "2026-12-29" }, "2027-01-05", o)).toThrow("at most 28");
  expect(() => periodOf({ from: "2026-12-02", to: "2026-12-01" }, "2027-01-05", o)).toThrow("after");
  expect(() => periodOf({ from: "yesterday" }, "2026-12-25", o)).toThrow("isn't a day");
  expect(periodOf({}, "2026-12-25", { usual: 14, most: 31, ahead: true })).toMatchObject({ from: "2026-12-25", to: "2027-01-07" });
});
test("pieces for Polar cover each day once", () => {
  const all = windows("2026-01-01", "2026-12-31", 90);
  expect(all.at(-1)!.from).toBe("2026-01-01");
  expect(all[0]!.to).toBe("2027-01-01");
  for (const [i, w] of all.entries()) if (i) expect(w.to).toBe(all[i - 1]!.from);
});

test("lengths are rounded before they're split", () => {
  expect(length(3 * 3600 + 59 * 60 + 40)).toBe("4 h");
  expect(clockLength(239.7)).toBe("4:00");
  expect(clockLength(3599.6)).toBe("1:00:00");
  expect(length(10)).toBe("under 1 min");
  expect(length(0)).toBe("0 min");
  expect(distance(999.7)).toBe("1.0 km");
  expect(distance(99_960)).toBe("100 km");
  expect(signed(-0.04)).toBe("0.0");
  expect(signed(0.04)).toBe("0.0");
  expect(fixed(-1.24)).toBe("−1.2");
});

describe("in the answers", () => {
  test("7 days are 7", async () => {
    const h = await here();
    const text = await h.ask("watch_sleep", { from: "2026-12-19", to: "2026-12-25" });
    expect(text.match(/^\d+ Dec: /gm)).toHaveLength(7);
  });
  test.each(["2026-03-29", "2026-10-25"])("a night when the clock changes (%s) has the right length", async (day) => {
    const h = await here({ now: momentOf(day, "12:00", HELSINKI) });
    const one = night(day, 1, HELSINKI, { from: "23:00:00", to: "07:00:00" });
    delete one["sleepEvaluation"].asleepDuration;
    h.fake.data = { ...dataOf("full", h.clock.now, HELSINKI), sleeps: [one] };
    expect(await h.ask("watch_sleep")).toContain(day === "2026-03-29" ? "in bed 28 Mar 23:00 – 29 Mar 7:00 (7 h)" : "in bed 24 Oct 23:00 – 25 Oct 7:00 (9 h)");
  });
  test("a workout at 23:50 is on the day when it began, also at the turn of the year", async () => {
    const h = await here({ now: at("2027-01-01T10:00:00+02:00") });
    h.fake.data = { ...dataOf("full", h.clock.now, HELSINKI), workouts: [workout({ id: "9", at: at("2026-12-31T23:50:00+02:00"), minutes: 30, zone: HELSINKI })] };
    expect(await h.ask("watch_workouts")).toMatch(/31 Dec 2026 23:50/);
    expect(await h.ask("watch_workout", { day: "2026-12-31" })).toMatch(/^31 December 2026 23:50/);
  });
  test("a watch that is a day ahead: its newest night is there", async () => {
    // The person connected in Helsinki and is in Tokyo
    const h = await here({ now: at("2026-12-25T23:30:00+02:00") });
    h.fake.zone = "Asia/Tokyo";
    expect(await h.ask("watch_sleep")).toMatch(/^Night to Saturday 26 December/);
    expect(await h.ask("watch_activity")).toMatch(/^26 December, until 6:30/);
  });
});
