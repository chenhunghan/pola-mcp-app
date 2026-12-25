/**
 * Finds out what Polar's documentation leaves open (docs/STATUS.md has the list),
 * with the person's own account: one request at a time, at most 90. It prints no
 * value (shape.ts) and saves nothing but the renewed sign-in.
 */
import { addDays, daysOf } from "./days.js";
import { NoTokens } from "./polar/auth.js";
import type { Polar } from "./polar/client.js";
import { DATA, SCOPES, USER_AGENT } from "./polar/names.js";
import { type Found, isObject, type Json, one, readActiveDays, readActivity, readBeats, readDetailed, readPlans, readRecharges, readSleepDays, readTests, readWarmth, readSaved, readWorkouts } from "./polar/read.js";
import { DIARY, goodBeats, paged, readCatalog, readContacts, readDiary, readEvents, readFaults, readProfiles, readPulseDays, readPulses, readRoute, readSubscriptions, readSyncs, readWakes } from "./polar/read-more.js";
import { DATA_MS, LARGE_BYTES, NoAnswer } from "./polar/send.js";
import { LEVELS } from "./reports/recharge.js";
import { midnight } from "./reports/workouts.js";
import { about, shapeOf } from "./shape.js";
import { Tell, Unexpected } from "./tell.js";

const MOST_REQUESTS = 90;
/** The rest isn't asked: Polar wants to be left alone, or nothing gets through */
class Stop extends Error {}

const yes = (is: boolean): string => (is ? "yes" : "no");
const share = (is: boolean[]): string => (is.length === 0 ? "nothing to compare" : is.every(Boolean) ? "always" : is.some(Boolean) ? "sometimes" : "never");

interface Path {
  name: string;
  path: string;
  /** The longest range without features, in days */
  most: number;
  timed?: boolean;
  features?: string[];
  /** The days that it has records for. The end day of a night's temperature is the day of waking */
  days: (body: unknown) => string[];
}
const daysIn = (read: (body: unknown) => Found<{ day: string }>) => (body: unknown) => read(body).items.map((i) => i.day);
const PATHS: Path[] = [
  { name: "workouts", path: "/training-sessions/list", most: 90, timed: true, days: daysIn(readWorkouts) },
  { name: "sleep", path: "/sleeps", most: 30, days: (body) => readSleepDays(body).items },
  { name: "Nightly Recharge", path: "/nightly-recharge-results", most: 28, days: daysIn(readRecharges) },
  { name: "activity", path: "/activity/list", most: 90, days: (body) => readActiveDays(body).items },
  { name: "heart rate", path: "/continuous-samples", most: 1, features: ["heart-rate-samples"], days: daysIn(readBeats) },
  { name: "tests", path: "/tests/list", most: 90, days: daysIn(readTests) },
  { name: "temperature", path: "/temperature-measurements", most: 28, days: daysIn(readWarmth) },
  { name: "plans", path: "/training-target/calendar-targets", most: 31, days: daysIn(readPlans) },
  { name: "the diary", path: "/calendar/list", most: 90, timed: true, features: Object.values(DIARY), days: daysIn(readDiary) },
  { name: "single beats", path: "/ppi-samples", most: 90, days: (body) => readPulseDays(body).items },
  { name: "wearing", path: "/skin-contacts", most: 90, days: (body) => readContacts(body).items.map((c) => c.start.day) },
  { name: "asleep or awake", path: "/sleep-wake-vectors", most: 7, days: daysIn(readWakes) },
];

/** For each watch: how many beats Polar gave, and the times of the good ones */
const goodTimes = (body: unknown): { all: number; at: number[] }[] =>
  readPulses(body).items.flatMap((i) => i.devices).map(({ beats }) => {
    const at: number[] = [];
    goodBeats(beats, (ms) => void at.push(ms));
    return { all: beats.length, at };
  });

/** True when nothing went wrong. */
export async function probe(polar: Polar, print: (line: string) => void): Promise<boolean> {
  const { store } = polar;
  let [requests, silent, fine] = [0, 0, true];
  const count = () => {
    if (++requests > MOST_REQUESTS) throw new Stop("that's as much as it asks");
  };
  /** The answer, or undefined when it isn't one. Only its status is said */
  const ask = async (what: string, path: string, query: string[][] = []): Promise<unknown> => {
    const signIn = store.get("signIn");
    if (!signIn) throw new Stop("the sign-in has ended");
    const url = new URL(DATA + path);
    for (const [name = "", value = ""] of query) url.searchParams.append(name, value);
    const access = await polar.access(signIn.n, count);
    count();
    try {
      const { status, wait, body } = await polar.place.send({ method: "GET", url, headers: { Authorization: `Bearer ${access}`, Accept: "application/json", "User-Agent": USER_AGENT }, ms: DATA_MS, most: LARGE_BYTES });
      silent = 0;
      print(`[${what}] status ${status}`);
      if (status === 429) {
        polar.pause(wait);
        throw new Stop(`Polar asks to wait. It says for how long: ${yes(wait !== undefined)}`);
      }
      if (status === 401) throw new Stop("Polar refused the sign-in");
      return status === 200 ? JSON.parse(body) : undefined;
    } catch (err) {
      if (err instanceof SyntaxError) print("  not JSON");
      else if (err instanceof NoAnswer) {
        print(`[${what}] no answer`);
        if (++silent >= 3) throw new Stop("Polar doesn't answer");
      } else if (err instanceof Unexpected) print(`[${what}] ${err.got}`);
      else throw err;
      fine = false;
      return undefined;
    }
  };
  /** What a step finds. An answer that isn't understood is said, and doesn't stop the others */
  const look = (what: string, find: () => string | undefined): void => {
    try {
      const found = find();
      if (found !== undefined) print(`=> ${what}: ${found}`);
    } catch (err) {
      fine = false;
      print(`=> ${what}: not understood${err instanceof Tell && "got" in err ? ` (${String(err.got)})` : ""}`);
    }
  };
  const range = (p: Path, from: string, to: string): string[][] => [["from", p.timed ? midnight(from) : from], ["to", p.timed ? midnight(to) : to], ...(p.features ?? []).map((f) => ["features", f])];
  const today = polar.today;

  print(`This asks Polar at most ${MOST_REQUESTS} things, one at a time, and changes nothing there.`);
  print("It prints how the answers are built: names of fields, kinds of values, yes or no.");
  print("None of your values, dates, names or ids. Of who you are, not even which fields there are.\n");
  try {
    // 1. One renewal
    const before = store.get("signIn");
    if (!before) throw new Stop("Polar isn't connected");
    store.spent(before.access);
    await polar.access(before.n, count);
    const after = store.get("signIn");
    if (!after || after.access === before.access) throw new Stop("the sign-in couldn't be renewed");
    print(`=> A renewal gives ${after.refresh === before.refresh ? "the same refresh token, or none" : "a new refresh token"}, and an access token for about ${Math.round((after.ends - after.renewedAt) / 3_600_000)} hours`);
    // 4. Scopes
    const ours = Object.values(SCOPES);
    print(`=> Polar says what was allowed: ${after.scopes ? `yes, ${ours.filter((s) => after.scopes?.includes(s)).length} of our ${ours.length}` : "no"}`);

    // 5. Dates
    const [week, tomorrow] = [addDays(today, -7), addDays(today, 1)];
    print("\nHow days are asked for");
    await ask("workouts, plain days", "/training-sessions/list", [["from", week], ["to", tomorrow]]);
    await ask("workouts, date and time", "/training-sessions/list", [["from", midnight(week)], ["to", midnight(tomorrow)]]);
    await ask("sleep, the same day twice", "/sleeps", [["from", today], ["to", today]]);
    await ask("the diary, plain days", "/calendar/list", [["from", week], ["to", tomorrow], ["features", "weight"]]);

    // 6. The newest records, and whether the end day is included
    const newest = new Map<string, string>();
    for (const p of PATHS) {
      print(`\n${p.name}`);
      const from = p.name === "plans" ? today : addDays(tomorrow, -p.most);
      const body = await ask(p.name, p.path, range(p, from, addDays(from, p.most)));
      if (body === undefined) continue;
      for (const line of shapeOf(body)) print(line);
      let day: string | undefined;
      look("records", () => {
        const days = p.days(body).toSorted();
        day = days.at(-1);
        return about(days.length);
      });
      if (!day) continue;
      newest.set(p.name, day);
      const last = day;
      const edge = await ask(`${p.name}, up to the day of the newest`, p.path, range(p, addDays(last, -1), last));
      if (edge !== undefined) look("the end day is included", () => yes(p.days(edge).includes(last)));
      if (p.name === "Nightly Recharge")
        look("pulse and breathing can be true when the intervals are milliseconds", () => {
          const all = readRecharges(body).items;
          return `${share(all.map((r) => r.pulse !== undefined))}, ${share(all.map((r) => r.breathing !== undefined))}. A level from 1 to ${LEVELS.length}: ${share(all.map((r) => r.level !== undefined))}`;
        });
      if (p.name === "tests") look("a result without features", () => share(readTests(body).items.map((t) => Object.keys(t).length > 1)));
    }

    // 7. Names for the days of plans
    print("\nplans, the names in the documentation");
    await ask("plans, fromDate and toDate", "/training-target/calendar-targets", [["fromDate", today], ["toDate", addDays(today, 14)]]);

    // 10. Details of workouts
    print("\nOne day in detail");
    const [workout, night, active] = [newest.get("workouts"), newest.get("sleep"), newest.get("activity")];
    if (workout) {
      const loads: boolean[] = [];
      const recent = [...new Set(daysOf({ from: addDays(workout, -20), to: workout }))].slice(0, 4);
      for (const [i, day] of recent.entries()) {
        const body = await ask("workouts of a day, with details", "/training-sessions/list", [["from", midnight(day)], ["to", midnight(addDays(day, 1))], ...["training-load-report", "laps", "statistics", "zones", "pause-times"].map((f) => ["features", f])]);
        if (body === undefined) continue;
        if (i === 0) for (const line of shapeOf(body)) print(line);
        look("", () => {
          for (const w of readDetailed(body).items) if (w.load !== undefined && w.loads.cardio) loads.push(Math.abs(w.load - w.loads.cardio.value) < 0.5);
          return undefined;
        });
      }
      print(`=> trainingLoad is the cardio load: ${share(loads)}`);
    }
    if (night) {
      const body = await ask("a night, with details", "/sleeps", [["from", night], ["to", addDays(night, 1)], ...["sleep-result", "sleep-evaluation", "sleep-score"].map((f) => ["features", f])]);
      if (body !== undefined) for (const line of shapeOf(body)) print(line);
    }
    // 12, 13. Steps and classes
    for (const [i, day] of (active ? [active, addDays(active, -1)] : []).entries()) {
      const body = await ask("a day's activity, with samples", "/activity/list", [["from", day], ["to", addDays(day, 1)], ["features", "samples"]]);
      if (body === undefined) continue;
      if (i === 0) for (const line of shapeOf(body)) print(line);
      look("two devices on one day", () => yes(readActivity(body).items.some((a) => a.devices.length > 1)));
      look("classes of activity in the order of their time", () => share(orders(body)));
      look("the day's steps are known", () => share(readActivity(body).items.map((a) => a.devices.every((d) => d.steps !== undefined))));
    }

    // 17. Beats
    const beating = newest.get("single beats");
    if (beating) {
      const body = await ask("a day's single beats", "/ppi-samples", [["from", beating], ["to", addDays(beating, 1)], ["features", "samples"]]);
      if (body !== undefined) {
        for (const line of shapeOf(body)) print(line);
        look("most beats are good enough to compute from", () => share(goodTimes(body).map((d) => d.at.length * 2 > d.all)));
        look("the times of beats go up", () => share(goodTimes(body).map((d) => d.at.every((at, i) => i === 0 || at > d.at[i - 1]!))));
      }
    }

    // 8. How far back
    print("\nHow far back");
    for (const p of PATHS.filter((p) => ["workouts", "sleep", "activity"].includes(p.name)))
      for (const years of [1, 2, 4, 8]) {
        const end = addDays(today, -365 * years);
        const body = await ask(`${p.name}, ${years === 1 ? "a year" : `${years} years`} ago`, p.path, range(p, addDays(end, -p.most), end));
        if (body !== undefined) look("records", () => yes(p.days(body).length > 0));
      }

    // 14
    print("\nOthers");
    for (const [name, path] of [["sports", "/sports/list"], ["devices", "/user-devices"]] as const) {
      const body = await ask(name, path);
      if (body !== undefined) for (const line of shapeOf(body)) print(line);
    }
    /** `read`: says how many there are, when it's understood */
    const single = async (name: string, path: string, read: (body: unknown) => string, only: (body: unknown) => unknown = (body) => body) => {
      const body = await ask(name, path);
      if (body === undefined) return undefined;
      look("", () => {
        const shown = only(body);
        for (const line of shapeOf(shown)) print(line);
        return undefined;
      });
      look("records", () => read(body));
      return body;
    };
    const many = (read: (body: unknown) => Found<unknown>) => (body: unknown) => about(read(paged(body).page).items.length);
    const saved = await single("saved workouts", "/training-target/favorites", many(readSaved));
    let route: string | undefined;
    look("a route among them", () => ((route = saved === undefined ? undefined : readSaved(saved).items.flatMap((g) => g.routes)[0]), yes(route !== undefined)));
    if (route) await single("a route", `/routes/${route}`, (body) => `with heights: ${yes(readRoute(body)?.climb !== undefined)}`);
    // Who the person is isn't looked at, not even which of it is there
    await single("the profile", "/user/account-data", () => "not counted", bodyAndSettings);
    await single("sport profiles", "/sports/profiles", many(readProfiles));
    await single("the list of sport profiles", "/sports/profile-list-catalog", (body) => about(readCatalog(body)?.length ?? 0));
    await single("subscriptions", "/subscriptions", many(readSubscriptions));
    await single("faults", "/error-logs", many(readFaults));
    await single("notes of the watch", "/telemetry-logs", many(readEvents));
    await single("syncs", "/mobile-telemetry-entries", many(readSyncs));
  } catch (err) {
    fine = false;
    // An error's own words only when they're this program's
    print(`\nStopped: ${err instanceof Stop ? err.message : err instanceof Tell || err instanceof NoTokens ? "the sign-in couldn't be used" : "a fault in this program"}.`);
  }
  print(`\n${fine ? "All of it was understood." : "Not all of it worked."} Requests: ${requests}. You can show the text above to someone who helps.`);
  return fine;
}

/** Of the account's details only the two parts that the program reads */
function bodyAndSettings(body: unknown): unknown {
  const account = one(body, ["physicalInformation", "localizationSettings", "basicInfo"], "account data") ?? {};
  return Object.fromEntries(
    ["physicalInformation", "localizationSettings"].flatMap((name) => {
      const part = account[name];
      return isObject(part) ? [[name, Object.fromEntries(Object.entries(part).filter(([field]) => !/sex|birth/i.test(field)))]] : [];
    }),
  );
}

/** For each list of classes, whether its times go up */
function orders(body: unknown): boolean[] {
  const found: boolean[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value))
      for (const [name, inner] of Object.entries(value))
        if (name === "activityInfos" && Array.isArray(inner)) {
          const times = inner.filter(isObject).map((i: Json) => String(i["time"]));
          found.push(times.every((t, i) => i === 0 || t >= String(times[i - 1])));
        } else walk(inner);
  };
  walk(body);
  return found;
}
