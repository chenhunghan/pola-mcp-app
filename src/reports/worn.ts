import { addDays, daysOf, localOf, longDay, longSpan, momentOf, type Period, shortDay, startOf } from "../days.js";
import type { Call } from "../polar/client.js";
import type { Found, Local } from "../polar/read.js";
import { type Contact, readContacts, readWakes, type Wakes } from "../polar/read-more.js";
import { apart, length, lines, noneFor, oddLine, tooOld } from "../say.js";

/** docs: the longest time of each, and how far back the second goes */
const WAKE_DAYS = 7;
const WAKE_BACK = 90;
/** Shorter breaks are only counted */
const SHORT = 5 * 60_000;
const MOST = 8;
/** A record can go on for as long as the watch isn't taken off, and is found by its first day (guess) */
const CONTACT_BACK = 14;

/** A time in which something was so, or wasn't. What's between two isn't known */
interface Stretch {
  from: number;
  to: number;
  is: boolean;
  /** Whether it still goes on isn't known */
  open?: boolean;
}
/**
 * All times are the watch's own clock, as in Polar's sleep and wake: 8:00 in Tokyo
 * is shown as 8:00. So a time is the moment when a clock in the saved zone shows the same.
 */
function shownAt({ day, clock, at }: Local, zone: string): number {
  // Exact, and right in an hour that comes twice
  if (at !== undefined && ((l) => l.day === day && l.clock === clock)(localOf(at, zone))) return at;
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return momentOf(day, hours * 60 + minutes, zone);
}

function wornIn({ start, stop, changes }: Contact, zone: string, now: number): Stretch[] {
  const from = shownAt(start, zone);
  // By how much time went by, where that's known: the watch may have changed its zone meanwhile
  const end = start.at !== undefined && stop.at !== undefined ? from + stop.at - start.at : shownAt(stop, zone);
  const to = Math.min(end, start.at === undefined ? now : from + now - start.at);
  return changes.map((change, i) => ({ from: from + change.ms, to: Math.min(from + (changes[i + 1]?.ms ?? Infinity), to), is: change.is })).filter((s): s is Stretch => s.is !== undefined && s.to > s.from);
}
/** The last state of today isn't given an end: whether it still holds isn't known */
function asleepIn(w: Wakes, zone: string, now: number): Stretch[] {
  const [start, end] = [startOf(w.day, zone), startOf(addDays(w.day, 1), zone)];
  return w.changes.flatMap((change, i) => {
    const next = w.changes[i + 1];
    const to = next ? start + next.ms : end <= now ? end : start + change.ms;
    const open = !next && end > now;
    return change.is === undefined || to < start + change.ms || (open && !change.is) ? [] : [{ from: start + change.ms, to, is: change.is, open }];
  });
}
/** The stretches of one day, cut at its ends */
const within = (all: Stretch[], from: number, to: number): Stretch[] => all.flatMap((s) => (s.to < from || s.from >= to || (s.to === from && s.from < from) ? [] : [{ ...s, from: Math.max(s.from, from), to: Math.min(s.to, to) }]));
/** Those that are so, with short breaks between them left out */
function joined(all: Stretch[]): { times: Stretch[]; breaks: number } {
  const times: Stretch[] = [];
  let breaks = 0;
  for (const s of all.filter((s) => s.is).toSorted((a, b) => a.from - b.from)) {
    const last = times.at(-1);
    if (last && s.from - last.to < SHORT) {
      if (s.from > last.to) breaks++;
      last.to = Math.max(last.to, s.to);
      last.open ||= s.open;
    } else times.push({ ...s });
  }
  return { times, breaks };
}

function spans(all: Stretch[], zone: string, day: string): string {
  const { times, breaks } = joined(all);
  const at = (ms: number, end = false) => ((l) => (end && l.day > day ? "24:00" : l.clock))(localOf(ms, zone));
  const shown = times.slice(0, MOST).map((s) => (s.open ? `from ${at(s.from)} on` : `${at(s.from)}–${at(s.to, true)}`));
  return `${shown.join(", ")}${times.length > MOST ? ` and ${times.length - MOST} more times` : ""}${breaks ? ` (${breaks} ${breaks === 1 ? "break" : "breaks"} under 5 min not shown)` : ""}`;
}
/** In seconds. A minute that two records have counts once */
function total(all: Stretch[], is: boolean): number {
  let [sum, end] = [0, 0];
  for (const s of all.filter((s) => s.is === is).toSorted((a, b) => a.from - b.from)) {
    sum += Math.max(0, s.to - Math.max(s.from, end));
    end = Math.max(end, s.to);
  }
  return sum / 1000;
}

interface Told {
  /** Its watches, as Polar calls them. "" for one without an id */
  devices: string[];
  odd: number;
  /** `name`: how a watch is told apart, the same in the whole answer */
  lines: (name: (device: string) => string) => string[];
}
/** What's said of each day and device, and the days without anything */
function byDay<T extends { device: string }>(period: Period, call: Call, items: T[], of: (item: T, zone: string, now: number) => Stretch[], say: (its: Stretch[], day: string) => string) {
  const devices = [...new Set(items.map((i) => i.device))];
  const without: string[] = [];
  const found = daysOf(period).flatMap((day) => {
    const [from, to] = [startOf(day, call.zone), startOf(addDays(day, 1), call.zone)];
    const its = devices.flatMap((device) => {
      const all = within(items.filter((x) => x.device === device).flatMap((x) => of(x, call.zone, call.now)), from, to);
      return all.length ? [{ day, device, said: say(all, day) }] : [];
    });
    if (!its.length) without.push(day);
    return its;
  });
  return { devices, found, without, told: (name: (device: string) => string) => found.map((f) => `${shortDay(f.day, call.today)}${name(f.device)}: ${f.said}.`) };
}

async function worn(call: Call, period: Period): Promise<Told> {
  const { items, odd } = readContacts(await call.get("wearing", "/skin-contacts", [["from", addDays(period.from, -CONTACT_BACK)], ["to", addDays(period.to, 1)]]));
  const { devices, found, without, told } = byDay(period, call, items, wornIn, (its, day) => {
    const [on, off] = [total(its, true), total(its, false)];
    const times = spans(its, call.zone, day);
    return `${on ? `worn ${length(on)}, ${times}` : "not worn in the time that's known"}${off ? `; known not to be worn ${length(off)}` : ""}`;
  });
  if (!found.length) return { devices: [], odd, lines: () => [noneFor("record of when the watch was worn", odd)] };
  return { devices, odd, lines: (name) => ["When the watch was on the skin:", ...told(name), without.length > 0 ? `No record for ${without.map((d) => shortDay(d, call.today)).join(", ")}: whether it was worn isn't known.` : "", "Times that aren't in here aren't known."] };
}

async function asleep(call: Call, period: Period): Promise<Told> {
  const oldest = addDays(call.today, 1 - WAKE_BACK);
  const from = period.from < oldest ? oldest : period.from;
  if (period.to < oldest) return { devices: [], odd: 0, lines: () => [`Asleep and awake: Polar gives this only for the last ${WAKE_BACK} days.`] };
  const older = from > period.from && `Asleep and awake before ${longDay(from, call.today)}: Polar gives this only for the last ${WAKE_BACK} days.`;
  const span = { ...period, from };
  const all: Found<Wakes>[] = await Promise.all(
    Array.from({ length: Math.ceil(daysOf(span).length / WAKE_DAYS) }, async (_, i) => {
      const first = addDays(from, i * WAKE_DAYS);
      const end = addDays(first, WAKE_DAYS);
      const last = addDays(period.to, 1);
      const { items, odd } = readWakes(await call.get("sleep", "/sleep-wake-vectors", [["from", first], ["to", end < last ? end : last]]));
      // The end day can come too, and the next piece has it as well
      return { items: items.filter((w) => w.day >= first && w.day < end && w.day <= period.to), odd };
    }),
  );
  const [items, odd] = [all.flatMap((a) => a.items), all.reduce((sum, a) => sum + a.odd, 0)];
  const { devices, found, without, told } = byDay(span, call, items, asleepIn, (its, day) => {
    const time = total(its, true);
    return its.some((s) => s.is) ? `asleep ${time ? `${length(time)}, ` : ""}${spans(its, call.zone, day)}` : "awake in the time that's known";
  });
  if (!found.length) return { devices: [], odd, lines: () => [lines(noneFor("record of being asleep or awake", odd), older)] };
  return { devices, odd, lines: (name) => ["Asleep, from midnight to midnight, naps too:", ...told(name), without.length > 0 ? `No record for ${without.map((d) => shortDay(d, call.today)).join(", ")}.` : "", older || ""] };
}

export async function wornReport(call: Call, period: Period): Promise<string> {
  const { got, failed } = await apart(() => worn(call, period), () => asleep(call, period));
  const known = [...new Set(got.flatMap((g) => g.devices))].filter(Boolean);
  const several = known.length > 1 || got.some((g) => g.devices.length > 1);
  const name = (device: string) => (several ? `, ${device ? `device ${known.indexOf(device) + 1}` : "device not given"}` : "");
  return lines(`${longSpan(period, call.today)}, the newest day first`, ...got.flatMap((g) => g.lines(name)), ...failed.map((message) => `Couldn't be loaded: ${message}`), tooOld(period, call.today), oddLine(got.reduce((sum, g) => sum + g.odd, 0)));
}
