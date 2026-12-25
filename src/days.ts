/**
 * Days as "2026-12-25", in the person's own time zone. A record's day is the one
 * that Polar gives, or the date in its local time: never one cut from UTC.
 */
import { Tell } from "./tell.js";

const DAY_MS = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Noon, so that no zone and no clock change can move it to another day */
const noon = (day: string): Date => new Date(`${day}T12:00:00Z`);
const dayOf = (date: Date): string => `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;
export const two = (n: number): string => String(n).padStart(2, "0");

export const isDay = (text: string): boolean => /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(noon(text).getTime()) && dayOf(noon(text)) === text;
export const addDays = (day: string, n: number): string => dayOf(new Date(noon(day).getTime() + n * DAY_MS));
/** How many days from one to the other: 0 for the same */
export const daysBetween = (from: string, to: string): number => Math.round((noon(to).getTime() - noon(from).getTime()) / DAY_MS);
/** Both days included, the newest first */
export const daysOf = ({ from, to }: Span): string[] => Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDays(to, -i));
export const mondayOf = (day: string): string => addDays(day, -((noon(day).getUTCDay() + 6) % 7));

export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone !== "";
  } catch {
    return false;
  }
}
/** What a clock there shows */
export function localOf(ms: number, zone: string): { day: string; clock: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map((p) => [p.type, p.value]));
  return { day: `${parts["year"]}-${parts["month"]}-${parts["day"]}`, clock: `${Number(parts["hour"])}:${parts["minute"]}` };
}
/** When a day begins there. Some begin at 1:00, where the clock changes at midnight */
export function startOf(day: string, zone: string): number {
  let at = Date.parse(`${day}T00:00:00Z`);
  // Twice, because the first guess can lie on the other side of a clock change
  for (let i = 0; i < 2; i++) {
    const { day: there, clock } = localOf(at, zone);
    const [hours = 0, minutes = 0] = clock.split(":").map(Number);
    at -= (daysBetween(day, there) * 1440 + hours * 60 + minutes) * 60_000;
  }
  return localOf(at, zone).day < day ? at + 3_600_000 : at;
}

/** The moment when a clock there shows this many minutes. In an hour that comes twice, one of the two; in one that's left out, just after it */
export function momentOf(day: string, minutes: number, zone: string): number {
  const wanted = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const { day: there, clock } = localOf(at, zone);
    const [h = 0, m = 0] = clock.split(":").map(Number);
    at += wanted - (Date.parse(`${there}T00:00:00Z`) + (h * 60 + m) * 60_000) - (((at % 60_000) + 60_000) % 60_000);
  }
  return at;
}

/** "25 December", with the year when it isn't this one */
export const longDay = (day: string, today: string): string => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`;
/** "25 Dec" */
export const shortDay = (day: string, today: string): string => longDay(day, today).replace(/ (\w{3})\w*/, " $1");
export const weekday = (day: string): string => WEEKDAYS[noon(day).getUTCDay()] ?? "";
/** "28 November – 25 December" */
export const longSpan = ({ from, to }: Span, today: string): string => (from === to ? longDay(to, today) : `${longDay(from, today)} – ${longDay(to, today)}`);
/** "21–25 Dec" */
export const shortSpan = ({ from, to }: Span, today: string): string => (from === to ? shortDay(to, today) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${shortDay(to, today)}` : `${shortDay(from, today)} – ${shortDay(to, today)}`);

/** Both days included */
export interface Span {
  from: string;
  to: string;
}
export interface Period extends Span {
  /** The last day to ask Polar about: a traveller's watch can be a day ahead of the saved time zone */
  last: string;
}
type Given = string | null | undefined;

/** The days that a tool was asked for. `usual`: how many without any given; `ahead`: they come instead of having been. */
export function periodOf(given: { from?: Given; to?: Given }, today: string, { usual, most, ahead = false }: { usual: number; most: number; ahead?: boolean }): Period {
  const [from, to] = [given.from || undefined, given.to || undefined];
  for (const day of [from, to]) if (day && !isDay(day)) throw new Tell(`“${day.slice(0, 20)}” isn't a day. Give days as YYYY-MM-DD, such as ${today}.`);
  let period: Period;
  if (ahead) {
    const first = from ?? (to && to < today ? addDays(to, 1 - usual) : today);
    const end = to ?? addDays(first, usual - 1);
    period = { from: first, to: end, last: end };
  } else {
    const end = to ?? (from && from > today ? from : today);
    period = { from: from ?? addDays(end, 1 - usual), to: end, last: to ? end : addDays(end, 1) };
  }
  if (period.from > period.to) throw new Tell("The first day is after the last one.");
  if (daysBetween(period.from, period.to) >= most) throw new Tell(`That's too many days: at most ${most} at once.`);
  return period;
}

/** Pieces that Polar takes in one request: `from` is included, `to` isn't. The newest first */
export function windows(from: string, last: string, size: number): Span[] {
  const all: Span[] = [];
  for (let end = addDays(last, 1); end > from; end = addDays(end, -size)) {
    const start = addDays(end, -size);
    all.push({ from: start > from ? start : from, to: end });
  }
  return all;
}
