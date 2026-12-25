/** What all answers say in the same way. */
import { addDays, daysBetween, longDay, type Period, shortDay, type Span, windows } from "./days.js";
import type { Found } from "./polar/read.js";
import { Tell } from "./tell.js";

export const SOURCE = "Source: Polar Flow.";

export const count = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n === 1 ? one : many}`;
/** "3,204" */
export const number = (n: number): string => Math.round(n).toLocaleString("en-US").replace("-", "−");
export const fixed = (n: number, digits = 1): string => n.toFixed(digits).replace(/^-(0(?:\.0*)?)$/, "$1").replace("-", "−");
export const signed = (n: number): string => (Number(n.toFixed(1)) > 0 ? `+${fixed(n)}` : fixed(n));

/** "7 h 12 min". Rounded first, so it's never 3 h 60 min. */
export function length(seconds: number): string {
  if (seconds > 0 && seconds < 30) return "under 1 min";
  const minutes = Math.round(seconds / 60);
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return h === 0 ? `${m} min` : m === 0 ? `${number(h)} h` : `${number(h)} h ${String(m).padStart(2, "0")} min`;
}
/** "5:51", "1:02:03" */
export function clockLength(seconds: number): string {
  const all = Math.round(seconds);
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60].map(String);
  return h === "0" ? `${m}:${s!.padStart(2, "0")}` : `${h}:${m!.padStart(2, "0")}:${s!.padStart(2, "0")}`;
}
/** "750 m", "9.1 km", "121 km" */
export function distance(metres: number): string {
  if (Math.round(metres) < 1000) return `${Math.round(metres)} m`;
  const km = metres / 1000;
  return km >= 99.95 ? `${number(km)} km` : `${fixed(km)} km`;
}

/** "SLEPT_QUITE_WELL" as "slept quite well" */
export const plain = (word: string): string => word.toLowerCase().replaceAll("_", " ").replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 60);

export const parts = (...all: (string | undefined | false)[]): string => all.filter(Boolean).join(", ");
export const lines = (...all: (string | undefined | false)[]): string => all.filter(Boolean).join("\n");

/** Of those that have a value, and how many haven't */
export function sumOf(values: (number | undefined)[]): { sum: number | undefined; without: number } {
  const known = values.filter((v) => v !== undefined);
  return { sum: known.length ? known.reduce((all, v) => all + v, 0) : undefined, without: values.length - known.length };
}
export function averageOf(values: (number | undefined)[]): { average: number | undefined; of: number } {
  const known = values.filter((v) => v !== undefined);
  return { average: known.length ? known.reduce((all, v) => all + v, 0) / known.length : undefined, of: known.length };
}

/** The reason isn't known, and mustn't sound as if it were */
const REASONS = {
  watch: "Either the watch wasn't worn or synced, or it doesn't measure this. Polar doesn't say which.",
  syncs: "Polar's app on the phone doesn't tell this for every watch.",
  diary: "Either nothing was written there, or it hasn't been synced. Polar doesn't say which.",
  workouts: "Either none was recorded or synced, or the watch doesn't record them. Polar doesn't say which.",
  tests: "Either none was done or synced, or the watch doesn't have them. Polar doesn't say which.",
  plan: "Either none is planned, or the plan isn't in Polar's calendar.",
} as const;
/** `odd`: how many records couldn't be read. With any, what's missing may be among them */
export const noneFor = (what: string, odd: number, when = "for these days", reason: keyof typeof REASONS = "watch"): string => (odd ? `Polar gave no ${what} ${when} that could be read.` : `Polar has no ${what} ${when}. ${REASONS[reason]}`);
/** The days without a record */
export function noneRecorded(days: string[], today: string, odd: number, one = "day"): string | undefined {
  if (!days.length) return undefined;
  const which = days.length > 12 ? count(days.length, one) : days.map((day) => shortDay(day, today)).join(", ");
  return odd ? `Nothing that could be read for ${which}.` : `None recorded for ${which}: the reason isn't known.`;
}
export const tooOld = ({ to }: Period, today: string): string | undefined => (to < addDays(today, -90) ? "Polar may not keep or give days this old." : undefined);
export const oddLine = (n: number): string | undefined => (n ? `${count(n, "record")} couldn't be read, so this isn't everything.` : undefined);

/**
 * Helps with the reason: one more request for the longest time that ends today.
 * `newest`: gives that time's days that have something.
 */
export async function helpWithReason(o: { today: string; period: Period; longest: number; what: string; seen?: string; newest: (from: string, last: string) => Promise<Found<string>> }): Promise<string | undefined> {
  const from = addDays(o.today, 1 - o.longest);
  const last = o.today;
  // It has just been looked at
  if (o.period.from <= from && o.period.to >= last) return undefined;
  try {
    const { items, odd } = await o.newest(from, last);
    const newest = items.toSorted().at(-1);
    if (!newest && odd) return "What Polar has at other times couldn't be read.";
    return newest ? `The newest ${o.what} at Polar is ${longDay(newest, o.today)}${o.seen ?? ", so the watch can do it"}.` : `There's none in the last ${o.longest} days either.`;
  } catch (err) {
    if (!(err instanceof Tell)) throw err;
    return "What Polar has at other times couldn't be looked up.";
  }
}

/** Asks for a long time in pieces. What's outside a piece is dropped: Polar can give the end day too, and the next piece has it as well */
export async function inPieces<T>(from: string, last: string, size: number, ask: (piece: Span) => Promise<Found<T>>, dayOf: (item: T) => string): Promise<Found<T>> {
  const pieces = await Promise.all(windows(from, last, size).map(async (w) => ({ w, ...(await ask(w)) })));
  return { items: pieces.flatMap(({ w, items }) => items.filter((item) => dayOf(item) >= w.from && dayOf(item) < w.to)), odd: pieces.reduce((sum, p) => sum + p.odd, 0) };
}
export const daysOnly = <T extends { day: string }>({ items, odd }: Found<T>): Found<string> => ({ items: items.map((i) => i.day), odd });

/** Parts that don't need each other: what fails is told, unless all do. */
export async function apart<T>(...all: (() => Promise<T>)[]): Promise<{ got: T[]; failed: string[] }> {
  const failed: Tell[] = [];
  const got = await Promise.all(
    all.map(async (one) => {
      try {
        return [await one()];
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        failed.push(err);
        return [];
      }
    }),
  );
  const why = [...new Set(failed.map((err) => err.message))];
  if (failed.length === all.length) throw why.length === 1 ? failed[0] : new Tell(why.join("\n"));
  return { got: got.flat(1) as T[], failed: why };
}

/** One day's part of an answer about several, or why there's none */
export type Tried<T> = { day: string; got: T } | { day: string; failed: Tell };
/** One request for each day. A day that fails doesn't take the others with it, unless all do. */
export async function eachDay<T>(days: string[], ask: (day: string) => Promise<T>): Promise<Tried<T>[]> {
  const all = await Promise.all(
    days.map(async (day): Promise<Tried<T>> => {
      try {
        return { day, got: await ask(day) };
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        return { day, failed: err };
      }
    }),
  );
  const failed = all.flatMap((t) => ("failed" in t ? [t.failed] : []));
  if (failed.length && failed.length === all.length) throw failed[0];
  return all;
}
/** Names the days that failed, and why */
export function failedLine(all: Tried<unknown>[], today: string): string | undefined {
  const failed = all.flatMap((t) => ("failed" in t ? [t] : []));
  if (!failed.length) return undefined;
  return `Couldn't be loaded: ${failed.map((t) => shortDay(t.day, today)).join(", ")}. ${failed[0]?.failed.message}`;
}
/** "3 of 28 days" */
export const partly = (n: number, all: number, one = "day"): string => `${n} of ${count(all, one)}`;
export const spanLength = ({ from, to }: Period): number => daysBetween(from, to) + 1;
