/**
 * Picks what's needed from Polar's answers. Each field is read on its own: null,
 * "", a missing field and a wrong type mean "not known", never 0, and numbers can
 * come as text. An empty answer is empty; another shape is an error.
 */
import { isDay, two } from "../days.js";
import { Unexpected } from "../tell.js";

export type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

// Single fields

export function num(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}
/** Only when it can be true: what lies outside is a value that wasn't measured, or a unit that isn't what we think */
export function between(least: number, value: unknown, most: number): number | undefined {
  const n = num(value);
  return n !== undefined && n >= least && n <= most ? n : undefined;
}
/** "28800s", "3.000000001s" */
export const seconds = (value: unknown): number | undefined => (typeof value === "string" ? between(0, value.trim().replace(/s$/, ""), 1e9) : between(0, value, 1e9));
export const millis = (value: unknown): number | undefined => between(0, value, 1e12);
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const objects = (value: unknown): Json[] => list(value).filter(isObject);
const object = (value: unknown): Json => (isObject(value) ? value : {});
/** "SLEEP_RATING_SLEPT_WELL" as "SLEPT_WELL". Undefined for what Polar doesn't know itself */
export function word(value: unknown, start: string): string | undefined {
  const found = text(value)?.replace(start, "");
  return found && !/(^|_)(UNKNOWN|UNSPECIFIED|UNRECOGNIZED|UNDEFINED|NOT_AVAILABLE)$/.test(found) ? found : undefined;
}

/** What a text that a person or a coach wrote may do to an answer: nothing. No line ends, no marks that end the quote, nothing invisible. */
export function quote(value: unknown, most: number): string | undefined {
  const plain = text(value)
    ?.replace(/[“”"„«»]/g, "'")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ")
    .trim();
  if (!plain) return undefined;
  const all = [...plain];
  return `“${all.length > most ? `${all.slice(0, most).join("").trim()}…` : plain}”`;
}

// Times

export interface Local {
  /** The day and the time that a clock there showed, as Polar wrote them */
  day: string;
  clock: string;
  /** The moment, when Polar gave the offset too */
  at: number | undefined;
}
/** "2025-01-01T23:12:33.435+02:00", "2025-01-01 12:12:33 +0200" or "2026-12-24T17:32:00" */
export function localTime(value: unknown): Local | undefined {
  const [, day = "", hour = "", minute = "", second = "00", zone] = /^(\d{4}-\d\d-\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)? ?(Z|[+-]\d\d:?\d\d)?$/.exec(text(value)?.trim() ?? "") ?? [];
  if (!isDay(day) || Number(hour) > 23 || Number(minute) > 59) return undefined;
  const at = zone ? Date.parse(`${day}T${hour}:${minute}:${second}${zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone}`) : NaN;
  return { day, clock: `${Number(hour)}:${minute}`, at: Number.isNaN(at) ? undefined : at };
}
/** "14:41:45" as minutes of the day */
function minuteOf(value: unknown): number | undefined {
  const [, hour, minute, second = "0"] = /^(\d\d):(\d\d)(?::(\d\d))?/.exec(text(value) ?? "") ?? [];
  const minutes = Number(hour) * 60 + Number(minute) + Number(second) / 60;
  return hour && minutes <= 1440 ? minutes : undefined;
}
const dayIn = (value: unknown): string | undefined => {
  const day = text(value)?.slice(0, 10) ?? "";
  return isDay(day) ? day : undefined;
};

// Lists

export interface Found<T> {
  items: T[];
  /** How many weren't understood */
  odd: number;
}

/** Names of fields and kinds of things, three deep: enough to see what's different, with no value. A name that could be a value, such as a day, is covered. */
export function outline(value: unknown, deep = 3): string {
  if (Array.isArray(value)) return value.length ? `[${outline(value[0], deep)}]` : "[]";
  if (!isObject(value)) return value === null ? "null" : typeof value;
  const names = Object.keys(value);
  const said = names.slice(0, 12).map((name) => {
    const inner = value[name];
    return `${/^[a-z][A-Za-z_]{1,40}$/.test(name) ? name : "?"}${typeof inner === "object" && inner !== null && deep > 1 ? ` ${outline(inner, deep - 1)}` : ""}`;
  });
  return `{${said.join(", ")}${names.length > 12 ? ", …" : ""}}`;
}
const unlike = (what: string, answer: unknown): Unexpected => {
  const looks = outline(answer);
  return new Unexpected(what, looks.length > 400 ? `${looks.slice(0, 400)}…` : looks);
};
const isNothing = (value: unknown): boolean => value === undefined || value === null || (typeof value === "object" && Object.values(value).every(isNothing));
/** Every list, a few levels down, with a record that has this field */
function listsWith(own: string, value: unknown, deep = 4): unknown[][] {
  if (typeof value !== "object" || value === null || deep === 0) return [];
  if (Array.isArray(value) && value.some((row) => isObject(row) && own in row)) return [value];
  return Object.values(value).flatMap((inner) => listsWith(own, inner, deep - 1));
}

/**
 * The list under these names, as in Polar's documentation. The real service
 * wraps some differently, or not at all, so otherwise it's the one list whose
 * records have the field `own`. Polar leaves a list out, or gives {} or [], when
 * there's nothing. Whatever else comes isn't an empty answer.
 */
function rows(answer: unknown, own: string, ...names: string[]): unknown[] {
  const named = names.reduce<unknown>((at, name) => (isObject(at) ? at[name] : undefined), answer);
  if (Array.isArray(named)) return named;
  if (isNothing(answer)) return [];
  const [found, ...others] = listsWith(own, answer);
  if (found && !others.length) return found;
  // Without a name around it, there's no doubt what it's meant to be
  if (Array.isArray(answer) && !others.length) throw unlike("records without what they're for", answer);
  throw unlike(`an answer without ${names[0]}`, answer);
}
function each<T>(all: unknown[], read: (row: Json) => T | undefined): Found<T> {
  const items = all.flatMap((row) => (isObject(row) ? (read(row) ?? []) : []) as T | T[]);
  // Something is there, so it mustn't be taken for nothing
  if (all.length && !items.length) throw unlike("records without what they're for", all);
  return { items, odd: all.length - items.length };
}

// Sleep

export interface Night {
  day: string;
  start: Local | undefined;
  end: Local | undefined;
  asleep: number | undefined;
  stages: { light: number | undefined; deep: number | undefined; rem: number | undefined } | undefined;
  awake: number | undefined;
  interruptions: number | undefined;
  efficiency: number | undefined;
  goal: number | undefined;
  rating: string | undefined;
  score: number | undefined;
  /** Polar says that it measured only the length */
  lengthOnly: boolean;
  batteryRanOut: boolean;
  edited: boolean;
}
export const readSleepDays = (answer: unknown): Found<string> => each(rows(answer, "sleepDate", "nightSleeps"), (row) => dayIn(row["sleepDate"]));
export const readNights = (answer: unknown): Found<Night> =>
  each(rows(answer, "sleepDate", "nightSleeps"), (row) => {
    const day = dayIn(row["sleepDate"]);
    if (!day) return undefined;
    const [bed, evaluation, score] = [object(object(row["sleepResult"])["hypnogram"]), object(row["sleepEvaluation"]), object(row["sleepScore"])];
    const [phases, breaks, analysis] = [object(evaluation["phaseDurations"]), object(evaluation["interruptions"]), object(evaluation["analysis"])];
    const kind = word(evaluation["sleepType"], "SLEEP_TYPE_");
    const lengthOnly = kind === "SLEEP_TIME_ONLY";
    const stages = { light: seconds(phases["light"]), deep: seconds(phases["deep"]), rem: seconds(phases["rem"]) };
    return {
      day,
      start: localTime(bed["sleepStart"]),
      end: localTime(bed["sleepEnd"]),
      // Nobody has a night of 0 minutes: it's what isn't measured
      asleep: seconds(evaluation["asleepDuration"]) || undefined,
      stages: !lengthOnly && (stages.light || stages.deep || stages.rem) ? stages : undefined,
      awake: lengthOnly ? undefined : (seconds(phases["wake"]) ?? seconds(breaks["totalDuration"])),
      interruptions: lengthOnly ? undefined : between(0, breaks["totalCount"], 1000),
      efficiency: between(1, analysis["efficiencyPercent"], 100),
      goal: seconds(bed["sleepGoal"]) || undefined,
      rating: word(bed["sleepRating"], "SLEEP_RATING_"),
      score: between(1, score["sleepScore"], 100),
      lengthOnly,
      batteryRanOut: bed["batteryRanOut"] === true,
      edited: Boolean(num(bed["sleepStartOffsetSeconds"]) || num(bed["sleepEndOffsetSeconds"])),
    };
  });

// Nightly Recharge

export interface Recharge {
  day: string;
  /** 1 to 6 */
  level: number | undefined;
  ans: number | undefined;
  hrv: number | undefined;
  usualHrv: number | undefined;
  pulse: number | undefined;
  breathing: number | undefined;
  tips: string[];
}
/** 60,000 divided by the interval, which is a guess for the unit: only when the result can be true */
const perMinute = (interval: unknown, least: number, most: number): number | undefined => between(least, 60_000 / (between(1, interval, 1e6) ?? NaN), most);
export const readRecharges = (answer: unknown): Found<Recharge> =>
  each(rows(answer, "sleepResultDate", "nightlyRechargeResults", "nightlyRechargeResults"), (row) => {
    const day = dayIn(row["sleepResultDate"]);
    return (
      day && {
        day,
        level: between(1, row["recoveryIndicator"], 6),
        ans: between(-10, row["ansStatus"], 10),
        hrv: between(1, row["meanNightlyRecoveryRmssd"], 500),
        usualHrv: between(1, row["meanBaselineRmssd"], 500),
        pulse: perMinute(row["meanNightlyRecoveryRri"], 25, 120),
        breathing: perMinute(row["meanNightlyRecoveryRespirationInterval"], 4, 40),
        tips: ["exerciseTip", "sleepTip", "vitalityTip"].flatMap((name) => quote(row[name], 160) ?? []),
      }
    ) || undefined;
  });

// Workouts

export interface Workout {
  id: string;
  day: string;
  clock: string;
  /** In seconds */
  length: number | undefined;
  metres: number | undefined;
  kcal: number | undefined;
  load: number | undefined;
  pulse: number | undefined;
  most: number | undefined;
  sport: string | undefined;
}
const idOf = (value: unknown): string | undefined => {
  const id = object(value)["id"];
  return typeof id === "number" ? String(id) : text(id)?.trim().slice(0, 60);
};
export const readWorkout = (row: Json): Workout | undefined => {
  const start = localTime(row["startTime"]);
  if (!start) return undefined;
  return { id: (idOf(row["identifier"]) ?? "").replace(/[^\w.-]/g, ""), day: start.day, clock: start.clock, ...effort(row), load: between(0, row["trainingLoad"], 100_000), pulse: between(20, row["hrAvg"], 250), most: between(20, row["hrMax"], 250) };
};
/** What a workout and each part of it have */
const effort = (row: Json) => ({ length: between(0.001, (millis(row["durationMillis"]) ?? NaN) / 1000, 1e6), metres: between(0.001, row["distanceMeters"], 1e7), kcal: between(1, row["calories"], 100_000), sport: idOf(row["sport"]) });
export const readWorkouts = (answer: unknown): Found<Workout> => each(rows(answer, "startTime", "trainingSessions"), readWorkout);

export interface Load {
  value: number;
  level: string | undefined;
}
export interface Part extends ReturnType<typeof effort> {
  climb: number | undefined;
  /** Minutes in each heart rate zone, in seconds */
  zones: (number | undefined)[];
  laps: { length: number | undefined; metres: number | undefined; pulse: number | undefined }[];
  power: { average: number; most: number | undefined } | undefined;
  cadence: number | undefined;
  runningIndex: number | undefined;
  pauses: number[];
  rounds: number;
  /** Names of movements, and how many sets */
  sets: Map<string, number>;
}
export interface Detailed extends Workout {
  name: string | undefined;
  note: string | undefined;
  comments: string[];
  benefit: string | undefined;
  /** In seconds */
  recovery: number | undefined;
  loads: { cardio: Load | undefined; muscle: Load | undefined; perceived: Load | undefined; felt: string | undefined };
  hills: { up: number | undefined; down: number | undefined; upMetres: number | undefined; downMetres: number | undefined } | undefined;
  parts: Part[];
}
/** seen in the docs: a list of { type, min, avg, max }. Its units aren't given there */
const statistic = (value: unknown, type: string): Json => objects(object(value)["statistics"]).find((s) => s["type"] === `STATISTICS_TYPE_${type}`) ?? {};
function readPart(row: Json): Part {
  const [laps, average] = [object(row["laps"]), between(1, statistic(row["statistics"], "POWER")["avg"], 5000)];
  const sets = new Map<string, number>();
  const rounds = objects(object(row["strengthTrainingResults"])["completedRounds"]);
  for (const set of rounds.flatMap((round) => objects(round["completedSets"]))) {
    if (set["type"] !== "SET_TYPE_WORK") continue;
    const name = quote(set["movement"], 40) ?? "a movement without a name";
    sets.set(name, (sets.get(name) ?? 0) + 1);
  }
  return {
    ...effort(row),
    climb: between(0, row["ascentMeters"], 20_000),
    zones: objects(objects(row["zones"]).find((z) => z["type"] === "ZONE_TYPE_HEART_RATE")?.["zones"]).map((z) => (millis(z["inZone"]) === undefined ? undefined : millis(z["inZone"])! / 1000)),
    laps: (objects(laps["laps"]).length ? objects(laps["laps"]) : objects(laps["autoLaps"])).map((lap) => ({ length: effort(lap).length, metres: effort(lap).metres, pulse: between(20, statistic(lap["statistics"], "HEART_RATE")["avg"], 250) })),
    power: average === undefined ? undefined : { average, most: between(1, statistic(row["statistics"], "POWER")["max"], 5000) },
    cadence: between(1, statistic(row["statistics"], "CADENCE")["avg"], 400),
    runningIndex: between(1, row["runningIndex"], 150),
    pauses: objects(row["pauseTimes"]).flatMap((p) => {
      const [from, to] = [localTime(p["startTime"]), localTime(p["endTime"])].map((t) => t?.at ?? (t && localTime(`${t.day}T${t.clock.padStart(5, "0")}Z`)?.at));
      return from !== undefined && to !== undefined && to >= from ? [(to - from) / 1000] : [];
    }),
    rounds: rounds.length,
    sets,
  };
}
const readLoad = (report: Json, name: string): Load | undefined => {
  const value = between(0, report[`${name}Load`], 100_000);
  const level = word(report[`${name}LoadInterpretation`], "LOAD_INTERPRETATION_");
  return value === undefined || level === "NOT_AVAILABLE" ? undefined : { value, level };
};
export const readDetailed = (answer: unknown): Found<Detailed> =>
  each(rows(answer, "startTime", "trainingSessions"), (row) => {
    const workout = readWorkout(row);
    if (!workout) return undefined;
    const [report, hills] = [object(row["trainingLoadReport"]), object(row["hillSplits"])];
    const felt = word(report["sessionRpe"], "RPE_");
    return {
      ...workout,
      name: quote(row["name"], 100),
      note: quote(row["note"], 500),
      comments: objects(row["comments"]).flatMap((c) => {
        const said = quote(c["note"], 200);
        return said ? [`${c["fromOtherUser"] === true ? "from somebody else " : ""}${said}`] : [];
      }),
      benefit: word(row["trainingBenefit"], "TRAINING_BENEFIT_"),
      recovery: between(1, (millis(row["recoveryTimeMillis"]) ?? NaN) / 1000, 1e7),
      loads: { cardio: readLoad(report, "cardio"), muscle: readLoad(report, "muscle"), perceived: readLoad(report, "perceived"), felt: felt === "NONE" ? undefined : felt },
      hills: Object.keys(hills).length ? { up: num(hills["totalUphillCount"]), down: num(hills["totalDownhillCount"]), upMetres: num(hills["totalUphillDistanceMeters"]), downMetres: num(hills["totalDownhillDistanceMeters"]) } : undefined,
      parts: objects(row["exercises"]).map(readPart),
    };
  });

// Activity

export type Class = "sitting" | "light" | "moderate" | "vigorous" | "not worn" | "asleep" | "unknown";
const CLASSES: Record<string, Class> = { SLEEP: "asleep", SEDENTARY: "sitting", LIGHT: "light", CONTINUOUS_MODERATE: "moderate", INTERMITTENT_MODERATE: "moderate", CONTINUOUS_VIGOROUS: "vigorous", INTERMITTENT_VIGOROUS: "vigorous", NON_WEAR: "not worn" };
export interface Worn {
  device: string;
  /** Undefined when Polar gave no samples */
  steps: number | undefined;
  /** When each class began, in minutes of the day, in their order */
  classes: { from: number; is: Class }[];
  /** The last minute that's known of */
  until: number;
}
export interface Active {
  day: string;
  devices: Worn[];
}
export const readActiveDays = (answer: unknown): Found<string> => each(rows(answer, "date", "activities", "activityDays"), (row) => dayIn(row["date"]));
export const readActivity = (answer: unknown): Found<Active> =>
  each(rows(answer, "date", "activities", "activityDays"), (row) => {
    const day = dayIn(row["date"]);
    if (!day) return undefined;
    const devices = objects(row["activitiesPerDevice"]).map((own): Worn => {
      const parts = objects(own["activitySamples"]);
      const counts = parts.map((p) => object(p["stepSamples"]));
      const samples = counts.flatMap((c) => list(c["steps"]).flatMap((n) => between(0, n, 10_000) ?? []));
      const classes = parts
        .flatMap((p) => objects(p["activityInfos"]))
        .flatMap((info) => {
          const from = minuteOf(info["time"]);
          return from === undefined ? [] : [{ from, is: CLASSES[word(info["activityClass"], "ACTIVITY_CLASS_") ?? ""] ?? ("unknown" as const) }];
        })
        .sort((a, b) => a.from - b.from);
      const ends = counts.flatMap((c) => {
        const [from, each] = [minuteOf(c["startTime"]), millis(c["interval"])];
        return from === undefined || each === undefined ? [] : [from + (list(c["steps"]).length * each) / 60_000];
      });
      return { device: text(object(own["deviceReference"])["deviceId"]) ?? "", steps: samples.length ? samples.reduce((sum, n) => sum + n, 0) : undefined, classes, until: Math.min(1440, Math.max(0, ...ends, ...classes.map((c) => c.from))) };
    });
    return { day, devices };
  });

// Heart rate

export interface Beats {
  day: string;
  device: string;
  /** `ms`: since the day began */
  samples: { ms: number; rate: number }[];
}
export const readBeats = (answer: unknown): Found<Beats> =>
  each(rows(answer, "date", "continuousSamples", "heartRateSamplesPerDay"), (row) => {
    const day = dayIn(row["date"]);
    const samples = objects(row["samples"]).flatMap((s) => {
      const [ms, rate] = [between(0, s["offsetMillis"], 25 * 3_600_000), between(20, s["heartRate"], 250)];
      return ms === undefined || rate === undefined ? [] : [{ ms, rate }];
    });
    return day ? { day, device: text(object(row["deviceRef"])["deviceId"]) ?? "", samples } : undefined;
  });

// Tests, temperature

export interface Test {
  day: string;
  fitness?: Json;
  orthostatic?: Json;
  jump?: Json;
  oxygen?: Json;
  ecg?: Json;
}
export const readTests = (answer: unknown): Found<Test> =>
  each(rows(answer, "startTime", "data", "tests"), (row) => {
    const names = { fitness: "fitnessTestResult", orthostatic: "orthostaticTestResult", jump: "jumpTestResult", oxygen: "spo2TestResult", ecg: "ecgTestResult" } as const;
    const day = localTime(row["startTime"])?.day ?? dayIn(row["startTime"]);
    return day ? { day, ...Object.fromEntries(Object.entries(names).flatMap(([own, name]) => (isObject(row[name]) ? [[own, row[name]]] : []))) } : undefined;
  });

export interface Warmth {
  /** The day when it ended: a night's is the day of waking */
  day: string;
  /** When it began, as Polar writes it */
  began: string;
  core: boolean;
  degrees: number[];
}
export const readWarmth = (answer: unknown): Found<Warmth> =>
  each(rows(answer, "measurementType", "temperatureMeasurementPeriod"), (row) => {
    const day = localTime(row["stopTime"])?.day ?? localTime(row["startTime"])?.day;
    const kind = word(row["measurementType"], "TM_");
    if (!day || !kind) return undefined;
    return { day, began: text(row["startTime"]) ?? day, core: kind === "CORE_TEMPERATURE", degrees: objects(row["temperatureMeasurementSamples"]).flatMap((s) => between(15, s["temperatureCelsius"], 45) ?? []) };
  });

// Plans, sports, devices

export interface Plan {
  day: string;
  clock: string | undefined;
  name: string | undefined;
  about: string | undefined;
  sport: string | undefined;
  done: boolean | undefined;
  /** In seconds, when the goal is a length */
  length: number | undefined;
  metres: number | undefined;
  phases: string[];
}
const digits = (value: unknown): string | undefined => (typeof value === "number" ? String(value) : text(value)?.trim());
function phaseOf(phase: Json): string {
  const inner = objects(phase["phaseOrRepeat"]);
  const times = between(2, phase["repeatCount"], 99);
  if (inner.length) return `${times === undefined ? "" : `${times} × `}(${inner.map(phaseOf).join(", ")})`;
  const [goal, intensity] = [object(phase["goal"]), object(phase["intensity"])];
  const [ms, metres] = [millis(goal["duration"]), num(goal["distance"])];
  const [low, high] = [num(intensity["lowerZone"]), num(intensity["upperZone"])];
  const size = goal["type"] === "DURATION" && ms ? `${Math.round(ms / 6000) / 10} min` : goal["type"] === "DISTANCE" && metres ? (metres >= 1000 ? `${Math.round(metres / 100) / 10} km` : `${Math.round(metres)} m`) : "until the person goes on";
  const unit = word(intensity["type"], "NONE")?.replace("_ZONES", "").replace("_", " ").toLowerCase();
  return `${size}${unit && low !== undefined ? ` in ${unit} zone ${low}${high !== undefined && high !== low ? `–${high}` : ""}` : ""}`;
}
export const readPlans = (answer: unknown): Found<Plan> =>
  each(rows(answer, "session", "trainingTarget"), (row) => {
    const session = object(row["session"]);
    const s = object(session["startTime"]);
    const [year, month, date, hour, minute] = ["year", "month", "day", "hour", "min"].map((name) => num(s[name]));
    const day = `${year}-${two(month ?? 0)}-${two(date ?? 0)}`;
    if (!isDay(day)) return undefined;
    const parts = objects(row["exercise"]);
    const sum = (values: (number | undefined)[]) => (values.length && values.every((v) => v !== undefined && v > 0) ? values.reduce<number>((all, v) => all + (v ?? 0), 0) : undefined);
    const length = sum(parts.map((p) => millis(p["duration"])));
    return {
      day,
      clock: hour === undefined ? undefined : `${hour}:${two(minute ?? 0)}`,
      name: quote(session["name"], 60),
      about: quote(session["description"], 200),
      sport: digits(session["sportId"]) ?? digits(parts[0]?.["sportId"]),
      done: typeof session["done"] === "boolean" ? session["done"] : undefined,
      length: length === undefined ? undefined : length / 1000,
      metres: sum(parts.map((p) => num(p["distance"]))),
      phases: parts.flatMap((p) => objects(p["phaseOrRepeat"])).map(phaseOf),
    };
  });

/** Names by their id. seen live: a bare list; docs: { sports: [] } */
export function readSports(answer: unknown): Record<string, string> {
  const all = rows(answer, "id", "sports");
  return Object.fromEntries(
    objects(all).flatMap((row) => {
      const id = idOf(row["id"]);
      const name = text(object(row["localizedNames"])["en"]) ?? text(row["name"])?.toLowerCase().replaceAll("_", " ");
      return id && name ? [[id, (name.charAt(0).toUpperCase() + name.slice(1)).replace(/[^\p{L}\p{N} ().,/&'+-]/gu, "").slice(0, 60)]] : [];
    }),
  );
}
export function readWatches(answer: unknown): string[] {
  const archived = objects(object(object(answer)["userDevicesData"])["archivedDevices"]).map((d) => object(d["deviceReference"])["uuid"]);
  return each(rows(answer, "productVariant", "devicesData"), (row) => {
    const name = quote(object(row["productVariant"])["productDescription"], 60)?.slice(1, -1);
    const uuid = object(row["deviceReference"])["uuid"];
    return name && `${name}${uuid !== undefined && archived.includes(uuid) ? " (not in use)" : ""}`;
  }).items.filter(Boolean) as string[];
}
