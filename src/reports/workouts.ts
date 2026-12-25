import { addDays, longSpan, mondayOf, type Period, shortDay, shortSpan, type Span } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Found, readSports, readWorkouts, type Workout } from "../polar/read.js";
import { count, daysOnly, distance, helpWithReason, inPieces, length, lines, noneFor, number, oddLine, parts, sumOf, tooOld } from "../say.js";
import { Tell } from "../tell.js";

/** docs: the longest time without features */
export const LONGEST = 90;
export const PATH = "/training-sessions/list";
/** seen live: a date and a time without a zone. A plain day is refused */
export const midnight = (day: string): string => `${day}T00:00:00`;

export async function workouts(call: Call, from: string, last: string): Promise<Found<Workout>> {
  const { items, odd } = await inPieces(from, last, LONGEST, async (w) => readWorkouts(await call.get("workouts", PATH, [["from", midnight(w.from)], ["to", midnight(w.to)]])), (w) => w.day);
  const start = (w: Workout) => `${w.day} ${w.clock.padStart(5, "0")}`;
  return { items: items.toSorted((a, b) => (start(a) < start(b) ? 1 : -1)), odd };
}

/** Names of sports, kept for a month. An answer is right without them too, so their failure is only told. */
export class Sports {
  private constructor(
    private names: Record<string, string>,
    readonly failed: boolean,
  ) {}
  static async of(call: Call): Promise<Sports> {
    const kept = call.store.get("sports");
    if (kept) return new Sports(kept, false);
    try {
      const names = readSports(await call.get("sports", "/sports/list"));
      if (Object.keys(names).length) call.store.saveSports(names);
      return new Sports(names, false);
    } catch (err) {
      if (!(err instanceof Tell)) throw err;
      return new Sports({}, true);
    }
  }
  /** "sport 123" for one that Polar's list doesn't have */
  name = (id: string | undefined): string => (id === undefined ? "sport not given" : (this.names[id] ?? `sport ${id.replace(/[^\w-]/g, "")}`));
  get note(): string | undefined {
    return this.failed ? "The names of sports couldn't be loaded, so there are numbers in their place." : undefined;
  }
}

const without = (n: number, all: number): string => (n ? ` (${n} of ${all} without a value)` : "");
/** "4, 3 h 50 min, training load 312" */
export function totals(all: Workout[], { metres = true } = {}): string {
  const [time, way, load] = [sumOf(all.map((w) => w.length)), sumOf(all.map((w) => w.metres)), sumOf(all.map((w) => w.load))];
  return parts(
    time.sum !== undefined && `${length(time.sum)}${without(time.without, all.length)}`,
    // Many sports have no distance, so it isn't worth a word that some don't
    metres && way.sum !== undefined && distance(way.sum),
    load.sum === undefined ? "training load not known" : `training load ${number(load.sum)}${without(load.without, all.length)}`,
  );
}
/** Monday to Sunday, cut to the days asked for. The newest first */
function weeks(all: Workout[], span: Span, today: string): string {
  const found: string[] = [];
  for (let monday = mondayOf(span.to); monday > addDays(span.from, -7); monday = addDays(monday, -7)) {
    const [first, sunday] = [monday > span.from ? monday : span.from, addDays(monday, 6)];
    const week = { from: first, to: sunday < span.to ? sunday : span.to };
    const its = all.filter((w) => w.day >= week.from && w.day <= week.to);
    const { sum, without } = sumOf(its.map((w) => w.load));
    found.push(`${shortSpan(week, today)} ${its.length === 0 ? "no workouts" : sum === undefined ? "not known" : `${number(sum)}${without ? " at least" : ""}`}`);
  }
  return `Training load by week (Mon–Sun): ${found.join(", ")}.`;
}
/** "Running (3), Cycling (1)" */
export function bySport(all: Workout[], sports: Sports): string {
  const times = new Map<string, number>();
  for (const w of all) times.set(sports.name(w.sport), (times.get(sports.name(w.sport)) ?? 0) + 1);
  const sorted = [...times].sort((a, b) => b[1] - a[1]);
  return `${sorted.slice(0, 8).map(([name, n]) => `${name} (${n})`).join(", ")}${sorted.length > 8 ? `, ${count(sorted.length - 8, "other sport")}` : ""}`;
}
export const pulse = (w: Workout): string | undefined => (w.pulse === undefined ? undefined : `pulse ${number(w.pulse)}${w.most === undefined ? "" : ` (max ${number(w.most)})`}`);
export const listed = (w: Workout, sports: Sports, today: string): string =>
  `${shortDay(w.day, today)} ${w.clock} ${parts(sports.name(w.sport), w.length === undefined ? "length not known" : length(w.length), w.metres !== undefined && distance(w.metres), pulse(w), w.load !== undefined && `load ${number(w.load)}`)} [id ${w.id || "missing"}]`;

export const noWorkout = (call: Call, period: Period): Promise<string | undefined> =>
  helpWithReason({ today: call.today, period, longest: LONGEST, what: "workout", newest: async (from, last) => daysOnly(await workouts(call, from, last)) });

export async function workoutsReport(call: Call, period: Period, { sport, limit }: { sport: string | undefined; limit: number }): Promise<string> {
  const { today } = call;
  const { items: all, odd } = await workouts(call, period.from, period.last);
  if (!all.length) return lines([noneFor("workouts", odd, undefined, "workouts"), await noWorkout(call, period), tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  const sports = await Sports.of(call);
  const wanted = sport?.toLowerCase();
  const items = wanted ? all.filter((w) => sports.name(w.sport).toLowerCase().includes(wanted) || w.sport === wanted) : all;
  const hidden = all.length - items.length;
  if (!items.length) return lines(`None of the ${count(all.length, "workout")} in ${longSpan(period, today)} is of that sport. There are: ${bySport(all, sports)}.`, sports.note, oddLine(odd));
  const span = { from: period.from, to: items[0]!.day > period.to ? items[0]!.day : period.to };
  return lines(
    `${longSpan(span, today)}: ${count(items.length, "workout")}${wanted ? " of that sport" : ""}, ${totals(items)}.`,
    !wanted && `Sports: ${bySport(items, sports)}.`,
    weeks(items, span, today),
    ...items.slice(0, limit).map((w) => listed(w, sports, today)),
    items.length > limit && `Shown: the newest ${limit} of ${items.length}. Ask with a higher limit, or for fewer days, to see the others.`,
    hidden > 0 && `Not counted: ${count(hidden, "workout")} of other sports.`,
    sports.note,
    oddLine(odd),
  );
}
