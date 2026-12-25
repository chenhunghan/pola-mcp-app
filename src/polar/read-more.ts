/** Picks what's needed from the kinds of data that came later, with the same care as read.ts. */
import { between, dayIn, digits, each, type Found, idOf, isObject, type Json, list, type Local, localTime, millis, num, object, objects, one, quote, rows, text, word } from "./read.js";

// The diary

/** Polar puts the kind of an entry in the name of its only field, and calls it a little different when asking */
export const DIARY = { note: "notes", feeling: "feeling", feedback: "feedback", perceivedRecovery: "perceived-recovery", weight: "weight", physicalInformation: "physical-information" } as const;
export interface Entry {
  day: string;
  clock: string;
  /** In kilograms */
  weight?: number;
  /** Quoted: the person wrote it */
  note?: string;
  feeling?: string;
  feedback?: string;
  recovery?: string;
  body?: Body;
}
/** docs: from 0, the best, to 1 */
const FEELINGS = ["awesome", "great", "okay", "not good", "bad"];
const SORE: Record<string, string> = { NONE: "muscles not sore", SOME: "muscles somewhat sore", MUCH: "muscles very sore" };
const TIRED: Record<string, string> = { NORMAL: "no more tired than usual", LITTLE: "a little tired", MUCH: "very tired" };

/** What's known of a body and its limits, in the diary and in the person's settings */
export interface Body {
  height: number | undefined;
  weight: number | undefined;
  most: number | undefined;
  resting: number | undefined;
  aerobic: number | undefined;
  anaerobic: number | undefined;
  vo2max: number | undefined;
  /** In watts */
  threshold: number | undefined;
  /** In seconds */
  sleepGoal: number | undefined;
}
export const readBody = (row: Json): Body => ({
  height: between(50, row["height"], 280),
  weight: between(15, row["weight"], 300),
  most: between(80, row["maximumHeartRate"], 260),
  resting: between(20, row["restingHeartRate"], 150),
  aerobic: between(50, row["aerobicThreshold"], 250),
  anaerobic: between(50, row["anaerobicThreshold"], 250),
  vo2max: between(5, row["vo2Max"], 100),
  threshold: between(30, row["functionalThresholdPower"], 1000),
  // docs: milliseconds
  sleepGoal: (between(3_600_000, row["sleepGoal"], 86_400_000) ?? NaN) / 1000 || undefined,
});

export const readDiary = (answer: unknown): Found<Entry> =>
  each(rows(answer, Object.keys(DIARY), "data", "entries"), (row) => {
    const kind = (Object.keys(DIARY) as (keyof typeof DIARY)[]).find((name) => isObject(row[name]));
    if (!kind) return undefined;
    const entry = row[kind] as Json;
    const when = localTime(entry["dateTime"]);
    const day = when?.day ?? dayIn(entry["dateTime"]);
    if (!day) return undefined;
    const known = <K extends string, V>(name: K, value: V | undefined) => (value === undefined ? {} : { [name]: value }) as Partial<Record<K, V>>;
    const said = [quote(entry["value"], 500), quote(entry["comment"], 200)] as const;
    const felt = between(0, entry["value"], 1);
    const recovery = [SORE[word(entry["muscleSoreness"], "MUSCLE_SORENESS_") ?? ""], TIRED[word(entry["overallFatigue"], "OVERALL_FATIGUE_") ?? ""], word(entry["sleepUserRating"], "SLEEP_USER_RATING_")?.toLowerCase().replaceAll("_", " ").replace(/[^a-z ]/g, "")].filter(Boolean).join(", ");
    return {
      day,
      clock: when?.clock ?? "",
      ...(kind === "weight" && known("weight", between(15, entry["value"], 300))),
      ...(kind === "note" && known("note", said[0])),
      ...(kind === "feeling" && known("feeling", [felt === undefined ? undefined : FEELINGS[Math.min(4, Math.floor(felt * 5 + 1e-6))], said[1]].filter(Boolean).join(" ") || undefined)),
      ...(kind === "feedback" && known("feedback", said[0])),
      ...(kind === "perceivedRecovery" && known("recovery", recovery || undefined)),
      ...(kind === "physicalInformation" && { body: readBody(entry) }),
    };
  });

// Routes

/** Its name stays out: people name routes after where they live */
export interface Route {
  metres: number | undefined;
  /** Metres of climbing, from the heights of its points. Undefined without them */
  climb: number | undefined;
  highest: number | undefined;
  /** Whether the watch says where to turn */
  turns: boolean;
}
/** Heights go up and down by a little everywhere: only a change of so many metres is a hill */
const HILL = 3;
export function readRoute(answer: unknown): Route | undefined {
  const route = one(answer, ["routePoints", "distanceMeters", "routeSource", "hasInstructions"], "a route");
  if (!route) return undefined;
  const points = objects(route["routePoints"]);
  const heights = points.flatMap((p) => between(-500, isObject(p["location"]) ? p["location"]["altitudeMeters"] : undefined, 9000) ?? []);
  // 0 everywhere is a height that nobody gave
  const known = heights.length > 1 && heights.length * 2 >= points.length && heights.some((h) => h !== 0);
  let [climb, from] = [0, heights[0] ?? 0];
  for (const h of heights) {
    if (Math.abs(h - from) < HILL) continue;
    climb += Math.max(0, h - from);
    from = h;
  }
  const metres = between(1, route["distanceMeters"], 1e7) ?? between(1, points.at(-1)?.["distanceFromStartMeters"], 1e7);
  return { metres, climb: known ? climb : undefined, highest: known ? heights.reduce((a, b) => Math.max(a, b)) : undefined, turns: route["hasInstructions"] === true };
}

// Beats, and when the watch was worn

export interface Pulses {
  day: string;
  /** Two watches without an id are two all the same */
  device: string;
  /** As Polar gave them, for `goodBeats`. A day has up to 100,000, so nothing is made of each */
  beats: unknown[];
}
/** An error of more milliseconds than this is as large as what's looked for */
export const MOST_ERROR = 30;
export const readPulseDays = (answer: unknown): Found<string> => each(rows(answer, ["ppiSamplesPerDevice", "date"], "dailyPpiSamples"), (row) => dayIn(row["date"]));
export const readPulses = (answer: unknown): Found<{ day: string; devices: Pulses[] }> =>
  each(rows(answer, ["ppiSamplesPerDevice", "date"], "dailyPpiSamples"), (row) => {
    const day = dayIn(row["date"]);
    if (!day) return undefined;
    const devices = objects(row["ppiSamplesPerDevice"]).map((own, i): Pulses => ({ day, device: text(object(own["recordingDevice"])["uuid"]) ?? `#${i}`, beats: list(own["ppiSamples"]) }));
    return { day, devices };
  });
/** Tells each beat that's good enough: when it was, since the day began, and how long, both in milliseconds. `sure`: false when Polar doesn't say how wrong it may be */
export function goodBeats(beats: unknown[], tell: (at: number, length: number, sure: boolean) => void): void {
  for (const beat of beats) {
    if (!isObject(beat) || beat["skinContact"] === false || beat["movement"] === true || beat["offline"] === true) continue;
    const error = between(0, beat["errorEstimateMillis"], 1e9);
    if (error !== undefined && error > MOST_ERROR) continue;
    const [at, length] = [between(0, beat["offsetMillis"], 25 * 3_600_000), between(240, beat["ppInterval"], 3000)];
    if (at !== undefined && length !== undefined) tell(at, length, error !== undefined);
  }
}

/** Something that changed at a time, in milliseconds. `is`: undefined when it isn't known from there on */
export interface Change {
  ms: number;
  is: boolean | undefined;
}
/**
 * In the order of their times. What can't be read ends what was known: the state
 * before it may have gone on, or not. `stateOf`: undefined when it can't be read.
 */
function changesOf(value: unknown, time: string, stateOf: (row: Json) => boolean | "not known" | undefined): { changes: Change[]; odd: number } {
  const changes: Change[] = [];
  let odd = 0;
  for (const [i, given] of list(value).entries()) {
    const row = object(given);
    // Polar leaves out some fields that are 0
    const ms = i === 0 && isObject(given) && row[time] === undefined ? 0 : millis(row[time]);
    const state = stateOf(row);
    if (ms === undefined || state === undefined) odd++;
    const last = changes.at(-1);
    if (ms !== undefined) changes.push({ ms, is: state === "not known" ? undefined : state });
    else if (last) last.is = undefined;
  }
  return { changes: changes.toSorted((a, b) => a.ms - b.ms), odd };
}
/** Records with changes in them, counting the changes that couldn't be read too */
const withChanges = <T extends { odd: number }>({ items, odd }: Found<T>): Found<T> => ({ items, odd: items.reduce((sum, i) => sum + i.odd, odd) });

export interface Contact {
  device: string;
  start: Local;
  stop: Local;
  /** Since the start. What was before the first isn't known */
  changes: Change[];
  odd: number;
}
export const readContacts = (answer: unknown): Found<Contact> =>
  withChanges(
    each(rows(answer, ["skinContactChanges", "stopTime"], "skinContactPeriods"), (row) => {
      const [start, stop] = [localTime(row["startTime"]), localTime(row["stopTime"])];
      if (!start || !stop) return undefined;
      return { device: text(object(row["deviceReference"])["uuid"]) ?? "", start, stop, ...changesOf(row["skinContactChanges"], "recordingTimeDeltaMilliseconds", (c) => (typeof c["skinContact"] === "boolean" ? c["skinContact"] : undefined)) };
    }),
  );

export interface Wakes {
  day: string;
  device: string;
  /** Since the day began */
  changes: Change[];
  odd: number;
}
export const readWakes = (answer: unknown): Found<Wakes> =>
  withChanges(
    each(rows(answer, ["sleepWakeStateChanges", "date"], "sleepWakeVectors"), (row) => {
      const day = dayIn(row["date"]);
      if (!day) return undefined;
      const stateOf = (c: Json) => ((state) => (state === undefined ? undefined : /(^|_)SLEEP$/.test(state) ? true : /(^|_)WAKE$/.test(state) ? false : "not known"))(text(c["newState"]));
      return { day, device: text(object(row["deviceReference"])["uuid"]) ?? "", ...changesOf(row["sleepWakeStateChanges"], "startOffset", stateOf) };
    }),
  );

// The person's settings

export interface Account {
  body: Body;
  /** Words of Polar's */
  settings: { background: string | undefined; typicalDay: string | undefined; units: string | undefined; week: string | undefined; power: number | undefined };
}
/**
 * Polar gives far more here: name, email, phone, address, birthday, sex, what the
 * person agreed to, and their clubs. None of it leaves this function.
 */
export function readAccount(answer: unknown): Account | undefined {
  const account = one(answer, ["physicalInformation", "localizationSettings", "basicInfo"], "account data");
  if (!account) return undefined;
  const [body, local] = [object(account["physicalInformation"]), object(account["localizationSettings"])];
  return {
    body: readBody(body),
    settings: {
      background: word(body["trainingBackground"], "TRAINING_BACKGROUND_"),
      typicalDay: word(body["typicalDay"], "TYPICAL_DAY_"),
      units: word(local["measurementUnit"], "MEASUREMENT_UNIT_"),
      week: word(local["firstDayOfWeek"], "FIRST_DAY_OF_WEEK_"),
      power: between(30, body["maximumAerobicPower"], 1500),
    },
  };
}

export interface SportProfile {
  uuid: string;
  sport: string;
  /** In beats a minute */
  zones: [number, number][];
  /** docs: "threshold" or "free" when it isn't Polar's own */
  source: string | undefined;
  /** docs: the units aren't given */
  others: { name: string; zones: [number, number][] }[];
  aerobic: number | undefined;
  anaerobic: number | undefined;
  /** km/h */
  speed: number | undefined;
  /** In watts */
  power: number | undefined;
  threshold: number | undefined;
  /** What's set for each watch */
  watches: { name: string | undefined; gps: string | undefined; lap: string | undefined; pause: string | undefined }[];
}
const zonesOf = (value: unknown, most: number): [number, number][] => {
  const all = objects(value).map((z) => [between(0, z["lowerLimit"], most), between(0, z["higherLimit"], most)] as const);
  // One that's missing would move the others to a wrong number
  return all.every(([low, high]) => low !== undefined && high !== undefined && high > 0) ? (all as unknown as [number, number][]) : [];
};
export const readProfiles = (answer: unknown): Found<SportProfile> =>
  each(rows(answer, "profile", "profiles"), (row) => {
    const profile = object(row["profile"]);
    const sport = digits(profile["sportId"]) ?? idOf(profile["sport"]);
    if (!sport) return undefined;
    const limits = object(object(profile["settings"])["zoneLimits"]);
    const others = [{ name: "power", zones: zonesOf(limits["powerZones"], 5000) }, { name: "speed", zones: zonesOf(limits["speedZones"], 1000) }];
    return {
      uuid: text(row["uuid"]) ?? "",
      sport,
      zones: zonesOf(limits["heartRateZones"], 260),
      source: word(limits["heartRateSettingSource"], "HEART_RATE_ZONE_SETTING_SOURCE_"),
      others: others.filter((o) => o.zones.length),
      aerobic: between(50, object(profile["aerobicThreshold"])["heartRateBpm"], 250),
      anaerobic: between(50, object(profile["anaerobicThreshold"])["heartRateBpm"], 250),
      speed: between(2, object(profile["maximumAerobicSpeed"])["speed"], 60),
      power: between(30, object(profile["maximumAerobicPower"])["power"], 1500),
      threshold: between(30, object(profile["functionalThresholdPower"])["power"], 1000),
      watches: objects(profile["productSettings"]).map((p) => {
        return {
          name: quote(object(p["product"])["modelName"], 40)?.slice(1, -1),
          gps: word(p["gpsSetting"], "GPS_SETTING_")?.replace(/^ON_/, ""),
          // How far or long isn't said: its unit isn't documented
          lap: word(object(p["autolapSettings"])["automaticLap"], "AUTOMATIC_LAP_"),
          pause: word(object(p["autoPause"])["trigger"], "AUTO_PAUSE_TRIGGER_"),
        };
      }),
    };
  });
/** The ids of the sport profiles on the watch, in its order. Undefined when Polar has no such list */
export function readCatalog(answer: unknown): string[] | undefined {
  const catalog = one(answer, ["activeSportProfileListIndex", "lists"], "a catalogue");
  if (!catalog) return undefined;
  const lists = objects(catalog["lists"]);
  // 0 can be left out, as in Polar's other answers
  const active = lists.length === 1 ? lists[0] : lists.find((l) => (num(l["index"]) ?? 0) === (num(catalog["activeSportProfileListIndex"]) ?? 0));
  return active && list(active["sportProfileUuids"]).flatMap((id) => text(id) ?? []);
}

export interface Subscription {
  name: string | undefined;
  status: string | undefined;
  ends: string | undefined;
  trial: boolean;
}
export const readSubscriptions = (answer: unknown): Found<Subscription> =>
  each(rows(answer, "subscriptionPlan", "userSubscriptions", "userSubscriptions"), (row) => {
    const name = quote(object(object(row["subscriptionPlan"])["subscriptionProduct"])["subscriptionProductName"], 60)?.slice(1, -1);
    const status = word(row["status"], "STATUS_");
    return name || status ? { name, status, ends: localTime(row["expiresAt"])?.day, trial: row["isFreeTrial"] === true } : undefined;
  });

// Syncs and faults

/** What Polar gives in pages has a token beside its list, also when that's empty, and perhaps inside what's around both */
export function paged(answer: unknown, deep = 3): { page: unknown; next: string | undefined } {
  if (!isObject(answer) || deep === 0) return { page: answer, next: undefined };
  const { nextPageToken, ...rest } = answer;
  let next = text(nextPageToken);
  const page = Object.fromEntries(
    Object.entries(rest).map(([name, value]) => {
      const inner = paged(value, deep - 1);
      next ??= inner.next;
      return [name, inner.page];
    }),
  );
  return { page, next };
}
export interface Sync {
  /** The moment, in UTC as the phone tells it */
  at: number;
  kind: string;
  /** Undefined when it isn't said */
  failed: boolean | undefined;
  cancelled: boolean;
  why: string | undefined;
  /** The phone may stop the app to save its battery */
  saving: boolean | undefined;
  phone: string | undefined;
  app: string | undefined;
}
/** Without what else Polar puts around it */
const unwrapped = (answer: unknown): unknown => ((inner) => (isObject(answer) && !("groups" in answer) && inner.length === 1 && isObject(inner[0]) ? unwrapped(inner[0]) : answer))(Object.values(object(answer)));
export const readSyncs = (given: unknown): Found<Sync> => {
  const answer = unwrapped(given);
  // docs: one object, although it's called groups
  const groups = isObject(answer) && isObject(answer["groups"]) ? (Object.keys(answer["groups"]).length ? [answer["groups"]] : []) : rows(answer, ["entries", "mobileApplicationName"], "groups");
  const all = each(groups, (g) => (Array.isArray(g["entries"]) || text(g["mobileApplicationName"]) ? g : undefined));
  const syncs = all.items.flatMap((group) => objects(group["entries"]).map((entry) => ({ group, entry }))).filter(({ entry }) => entry["type"] !== "CONNECTION_AVAILABILITY");
  const items = syncs.flatMap(({ group, entry }): Sync[] => {
    const at = localTime(entry["startDateTime"])?.at;
    const kind = text(entry["type"]);
    if (at === undefined || !kind) return [];
    const told = new Map(objects(entry["data"]).map((d) => [String(d["key"]), d["value"]]));
    const is = (key: string): boolean | undefined => ((said) => (/^(true|1|yes)$/i.test(said) ? true : /^(false|0|no)$/i.test(said) ? false : undefined))(String(told.get(key) ?? ""));
    const [failed, cancelled] = [is("SYNC_FAILED"), is("SYNC_CANCELLED") === true];
    const phone = [group["phoneManufacturer"], group["phoneModel"], group["phoneOsVersion"]].map((v) => text(v)?.trim()).filter(Boolean).join(" ");
    const app = [group["mobileApplicationName"], group["mobileApplicationVersion"]].map((v) => text(v)?.trim()).filter(Boolean).join(" ");
    return [{ at, kind, failed, cancelled, why: failed || cancelled ? quote(told.get(failed ? "SYNC_FAILURE_REASON" : "SYNC_CANCELLATION_REASON"), 100) : undefined, saving: is("MOBILE_BATTERY_OPTIMIZATION_ENABLED"), phone: quote(phone, 60)?.slice(1, -1), app: quote(app, 40)?.slice(1, -1) }];
  });
  return { items, odd: all.odd + syncs.length - items.length };
};
export interface Fault {
  day: string;
  clock: string;
  watch: string | undefined;
  firmware: string | undefined;
  battery: number | undefined;
  doing: string | undefined;
  /** docs: a kind of crash of its own, `CRASH_TEST` */
  test: boolean;
}
export const readFaults = (answer: unknown): Found<Fault> =>
  each(rows(answer, ["crashType", "deviceUptimeSec"], "errorLogs"), (row) => {
    const when = localTime(row["timestamp"]);
    return when && { day: when.day, clock: when.clock, watch: quote(row["productName"], 40)?.slice(1, -1), firmware: quote(row["firmwareVersion"], 20)?.slice(1, -1), battery: between(1, row["batteryLevel"], 100), doing: word(row["deviceState"], "STATE_"), test: /(^|_)TEST$/.test(text(row["crashType"]) ?? "") };
  });
/** What the watch noted, and how often. Polar gives no day for it */
export const readEvents = (answer: unknown): Found<{ said: string[] }> => each(rows(answer, "events", "telemetryLogs"), (row) => (Array.isArray(row["events"]) ? { said: objects(row["events"]).flatMap((e) => quote(e["eventDescription"], 60) ?? []) } : undefined));
