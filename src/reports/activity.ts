import { addDays, daysOf, localOf, longDay, type Period, shortDay, two } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Active, type Class, type Found, readActiveDays, readActivity, type Worn } from "../polar/read.js";
import { eachDay, failedLine, helpWithReason, inPieces, length, lines, noneFor, noneRecorded, number, oddLine, tooOld } from "../say.js";
import { Tell } from "../tell.js";

/** docs: the longest time without features, which gives only the days */
const LONGEST = 90;

export async function activityOf(call: Call, day: string): Promise<{ active: Active | undefined; odd: number }> {
  const { items, odd } = readActivity(await call.get("activity", "/activity/list", [["from", day], ["to", addDays(day, 1)], ["features", "samples"]]));
  // seen live: the day after comes too
  return { active: items.find((a) => a.day === day), odd };
}
const activeDays = (call: Call, from: string, last: string): Promise<Found<string>> => inPieces(from, last, LONGEST, async (w) => readActiveDays(await call.get("activity", "/activity/list", [["from", w.from], ["to", w.to]])), (day) => day);
export const noActivity = (call: Call, period: Period): Promise<string | undefined> => helpWithReason({ today: call.today, period, longest: LONGEST, what: "day with activity", newest: (from, last) => activeDays(call, from, last) });

/** Until when a day is known, in minutes. Samples can be filled up to the day's end, so never later than now */
function known(worn: Worn, day: string, call: Call): number {
  const now = localOf(call.now, call.zone);
  if (now.day !== day) return worn.steps === undefined && day < now.day ? 1440 : worn.until;
  const [hours = 0, minutes = 0] = now.clock.split(":").map(Number);
  return Math.min(worn.until, hours * 60 + minutes);
}
const at = (minutes: number): string => `${Math.floor(minutes / 60)}:${two(Math.floor(minutes % 60))}`;

const ORDER: Class[] = ["light", "moderate", "vigorous", "sitting", "asleep", "not worn", "unknown"];
/** What a line about one of many days has */
const FEW: Class[] = ["moderate", "vigorous", "sitting", "not worn"];
/** In minutes. Each class lasts until the next one begins */
function timesOf(worn: Worn, until: number): Map<Class, number> {
  const times = new Map<Class, number>();
  worn.classes.forEach((c, i) => {
    const end = Math.min(worn.classes[i + 1]?.from ?? until, until);
    if (end > c.from) times.set(c.is, (times.get(c.is) ?? 0) + end - c.from);
  });
  return times;
}
function classes(worn: Worn, until: number, wanted: Class[]): string {
  const times = timesOf(worn, until);
  return wanted.flatMap((is) => (times.has(is) ? [`${is === "unknown" ? "of an unknown kind" : is} ${length((times.get(is) ?? 0) * 60)}`] : [])).join(", ");
}
/** In seconds, by the watch that knows the most. Undefined also when it can't be had: it's only a help for another answer */
export async function asleepByNoon(call: Call, day: string, asked = activityOf(call, day)): Promise<number | undefined> {
  try {
    const { active } = await asked;
    return Math.max(0, ...(active?.devices ?? []).map((worn) => timesOf(worn, Math.min(known(worn, day, call), 720)).get("asleep") ?? 0)) * 60 || undefined;
  } catch (err) {
    if (!(err instanceof Tell)) throw err;
    return undefined;
  }
}
export const steps = (worn: Worn): string => (worn.steps === undefined ? "steps not given" : `${number(worn.steps)} steps`);
export const soFar = (worn: Worn, day: string, call: Call): string | undefined => (known(worn, day, call) < 1435 ? at(known(worn, day, call)) : undefined);

function dayLines(active: Active, call: Call, many: boolean): string[] {
  const name = many ? shortDay(active.day, call.today) : longDay(active.day, call.today);
  if (!active.devices.length) return [`${name}: Polar lists this day, but gave nothing about it.`];
  return active.devices.map((worn, i) => {
    const until = soFar(worn, active.day, call);
    const kinds = classes(worn, known(worn, active.day, call), many ? FEW : ORDER);
    return `${name}${until ? `, until ${until}` : ""}${active.devices.length > 1 ? `, device ${i + 1}` : ""}: ${steps(worn)}.${kinds ? ` About: ${kinds}.` : ""}${!many && worn.still ? ` Long times without moving: ${worn.still}.` : ""}`;
  });
}

export async function activityReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const asked = daysToAsk(call, period);
  const tried = await eachDay(asked, (day) => activityOf(call, day));
  const got = tried.flatMap((t) => ("got" in t ? [{ day: t.day, ...t.got }] : []));
  const days = got.flatMap((g) => g.active ?? []);
  const odd = got.reduce((sum, g) => sum + g.odd, 0);
  if (!days.length) return lines([noneFor("steps or activity", odd, got.length < tried.length ? "for the days that could be loaded" : undefined), await noActivity(call, period), tooOld(period, today)].filter(Boolean).join(" "), failedLine(tried, today), oddLine(odd));
  const missing = got.filter((g) => !g.active && g.day <= period.to).map((g) => g.day);
  return lines(
    ...days.flatMap((active) => dayLines(active, call, days.length > 7)),
    days.some((d) => d.devices.length > 1) && "The devices of one day may have counted the same steps, so they aren't added up.",
    noneRecorded(missing, today, odd),
    "Steps are the sum of the watch's samples.",
    failedLine(tried, today),
    oddLine(odd),
  );
}

/** For what takes a request for each day: tomorrow only when it has begun somewhere, where the person may be travelling */
export function daysToAsk(call: Call, period: Period): string[] {
  const further = period.last > period.to && localOf(call.now, "Pacific/Kiritimati").day >= period.last;
  return daysOf({ from: period.from, to: further ? period.last : period.to });
}
