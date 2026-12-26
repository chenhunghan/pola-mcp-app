import { addDays, daysOf, longDay, longSpan, type Period, shortDay, weekday } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Found, type Night, readNights, readSleepDays } from "../polar/read.js";
import { AGAINST } from "./recharge.js";
import { Tell } from "../tell.js";
import { type activityOf, asleepByNoon } from "./activity.js";
import { averageOf, count, eachDay, failedLine, fixed, helpWithReason, inPieces, length, lines, noneFor, noneRecorded, number, oddLine, parts, plain, tooOld } from "../say.js";

/** docs: the longest time without features, which gives only the days */
export const LONGEST = 30;

export async function sleepDays(call: Call, from: string, last: string): Promise<Found<string>> {
  const { items, odd } = await inPieces(from, last, LONGEST, async (w) => readSleepDays(await call.get("sleep", "/sleeps", [["from", w.from], ["to", w.to]])), (day) => day);
  return { items: [...new Set(items)].toSorted().reverse(), odd };
}
/** From the moments, so that it's right in a night when the clocks change, and on a journey */
const inBed = (n: Night): number | undefined => (n.start?.at !== undefined && n.end?.at !== undefined && n.end.at > n.start.at ? (n.end.at - n.start.at) / 1000 : undefined);
/** Our own choice: a longer one is told as the night, since some people sleep by day */
const SHORT = 5 * 60;
const [MORNING, LATE] = [9 * 60, 22 * 60];
const minuteOf = (clock: string): number => ((parts) => (parts[0] ?? 0) * 60 + (parts[1] ?? 0))(clock.split(":").map(Number));
/**
 * docs: Polar counts a day of sleep from 18:00 to 18:00, and keeps the longest one
 * in it. So while the night is missing, a short sleep of the evening before, or a
 * nap, stands in its place. It mustn't be told as the night.
 */
function isOutside(n: Night): boolean {
  const { day, start, end } = n;
  if (!start || !end || start.day !== end.day) return false;
  const [from, to] = [minuteOf(start.clock), minuteOf(end.clock)];
  return (inBed(n) ?? (to - from) * 60) < SHORT * 60 && (end.day < day || (from >= MORNING && to <= LATE));
}
/** The night of a day, if there's one, and the other sleeps: two devices, or a sleep outside the night */
export interface Slept {
  night: Night | undefined;
  others: { sleep: Night; outside: boolean }[];
}
export async function nightsOf(call: Call, day: string, more: string[] = []): Promise<Slept & { odd: number; without?: string | undefined }> {
  const features = ["sleep-result", "sleep-evaluation", "sleep-score"].map((name) => ["features", name]);
  const { body, without } = await call.getMore("sleep", "/sleeps", [["from", day], ["to", addDays(day, 1)], ...features], more);
  const { items, odd } = readNights(body);
  const all = items.filter((n) => n.day === day).toSorted((a, b) => (b.asleep ?? 0) - (a.asleep ?? 0));
  // The longest of those in the night
  const night = all.find((n) => !isOutside(n));
  return { night, others: all.filter((n) => n !== night).map((sleep) => ({ sleep, outside: isOutside(sleep) })), odd, without };
}
export const noNight = (call: Call, period: Period): Promise<string | undefined> => helpWithReason({ today: call.today, period, longest: LONGEST, what: "night", newest: (from, last) => sleepDays(call, from, last) });

/** "in bed 24 Dec 23:08 – 25 Dec 6:49 (7 h 41 min)". With its days: Polar can count the evening before to a day. The length is what the Flow app shows first */
function bed(n: Night, today: string): string | undefined {
  if (!n.start || !n.end) return undefined;
  const span = inBed(n);
  return `in bed ${shortDay(n.start.day, today)} ${n.start.clock} – ${n.end.day === n.start.day ? "" : `${shortDay(n.end.day, today)} `}${n.end.clock}${span === undefined ? "" : ` (${length(span)})`}`;
}
/** "asleep 7 h 12 min, in bed 24 Dec 23:08 – 25 Dec 6:49 (7 h 41 min)" */
const asleep = (n: Night, today: string): string => parts(n.asleep === undefined ? "time asleep not known" : `asleep ${length(n.asleep)}`, bed(n, today));
const RATINGS: Record<string, string> = { SLEPT_BAD: "bad", SLEPT_QUITE_BAD: "quite bad", SLEPT_NEITHER_BAD_NOR_WELL: "neither good nor bad", SLEPT_QUITE_WELL: "quite good", SLEPT_WELL: "good" };

function oneNight(n: Night, today: string): string {
  const { stages } = n;
  const known = stages && [["light", stages.light], ["deep", stages.deep], ["REM", stages.rem], ["stage not known", stages.unknown || undefined]].flatMap(([name, value]) => (value === undefined ? [] : [`${name} ${length(Number(value))}`]));
  const awake = n.awake !== undefined && `awake ${length(n.awake)}${n.interruptions === undefined ? "" : ` in ${count(n.interruptions, "interruption")}`}`;
  const sentence = (text: string) => `${text[0]?.toUpperCase()}${text.slice(1)}.`;
  return lines(
    `${asleep(n, today)}.${n.score === undefined ? "" : ` Score ${number(n.score)} of 100.`}`,
    n.lengthOnly ? "Polar measured only the length of this sleep, no stages." : known ? sentence(parts(...known, awake)) : `Polar gave no stages for this sleep.${awake ? ` ${sentence(awake)}` : ""}`,
    [n.efficiency !== undefined && `Efficiency ${number(n.efficiency)} %.`, n.goal !== undefined && `Goal ${length(n.goal)}.`, n.rating && `The person rated it: ${RATINGS[n.rating] ?? plain(n.rating)}.`].filter(Boolean).join(" "),
    [n.against !== undefined && n.score !== undefined && `The score is ${AGAINST[Math.round(n.against) - 1]} the person's usual.`, n.scores.length > 0 && `Its parts, of 100 each: ${n.scores.map(([name, value]) => `${name} ${number(value)}`).join(", ")}.`].filter(Boolean).join(" "),
    [n.continuity !== undefined && `Continuity ${fixed(n.continuity)} of 5.`, n.long !== undefined && `Long interruptions: ${n.long || "none"}.`, n.cycles !== undefined && `${count(n.cycles, "sleep cycle")}.`].filter(Boolean).join(" "),
    n.batteryRanOut && "The watch's battery ran out, so the end may be missing.",
    n.edited && `The person changed this night's times in Flow.${n.before ? ` Before, it was ${n.before.start.clock}–${n.before.end.clock}.` : ""}`,
  );
}
/** The same with the score and the rest that matters most, in one line */
const shortNight = (n: Night, today: string): string =>
  parts(asleep(n, today), n.score !== undefined && `score ${number(n.score)}`, n.stages?.deep !== undefined && `deep ${length(n.stages.deep)}`, n.stages?.rem !== undefined && `REM ${length(n.stages.rem)}`, n.lengthOnly && "only the length measured", n.batteryRanOut && "battery ran out", n.edited && "times changed by the person");

/** "no record of the night yet". Never "no sleep": the person may have slept. `odd`: the one that couldn't be read may be it */
export const noRecord = (what: string, day: string, today: string, odd: number): string => `no record of ${what}${odd ? " that could be read" : day < today ? "" : " yet"}`;
/** Tomorrow's, without a night: a sleep of this evening. It's told after last night */
export const isEvening = ({ day, night }: { day: string; night: Night | undefined }, today: string): boolean => day > today && !night;
/** Of a day that the list has, and whose details hold no sleep */
const noDetails = (odd: number): string => (odd ? "nothing that could be read." : "Polar lists it, but gave no details.");
/** One line for each sleep of a day. `listOdd`: how many of the list couldn't be read. One of them may be this night */
export function sleptLines(name: string, { day, night, others, odd }: Slept & { day: string; odd: number }, today: string, listOdd: number): string[] {
  // Tomorrow's night isn't missing: it's still to come
  const told = others.map(({ sleep, outside }, i) => `${name}${night || i || day > today ? (outside ? ", outside the night" : ", another sleep") : `: ${noRecord("the night", day, today, odd + listOdd)}. Outside the night`}: ${shortNight(sleep, today)}.`);
  if (!night && !told.length) return [`${name}: ${noDetails(odd)}`];
  return night ? [`${name}: ${shortNight(night, today)}.`, ...told] : told;
}

/** While a night is missing: whether the person slept, as far as the watch's activity knows. It's an extra, so nothing is said when it can't be had. `odd`: the record may be there, and only not be read */
export async function nightHint(call: Call, day: string, odd: number, active?: ReturnType<typeof activityOf>): Promise<string | undefined> {
  const time = await asleepByNoon(call, day, active);
  if (time === undefined) return undefined;
  return `By the watch's activity the person was asleep for about ${length(time)} between midnight and noon on ${shortDay(day, call.today)}${odd || day < call.today ? "" : ", so the night's record may still come"}.`;
}

export function averages(nights: Night[]): string {
  const [time, score] = [averageOf(nights.map((n) => n.asleep)), averageOf(nights.map((n) => n.score))];
  return `Average: ${parts(time.average === undefined ? "time asleep not known" : `asleep ${length(time.average)} (${count(time.of, "night")})`, score.average !== undefined && `score ${number(score.average)} (${count(score.of, "night")})`)}.`;
}

/** `days`: undefined for the newest night. */
export async function sleepReport(call: Call, period: Period | undefined): Promise<string> {
  const { today } = call;
  if (!period) {
    const { items, odd } = await sleepDays(call, addDays(today, 2 - LONGEST), addDays(today, 1));
    let [newest] = items;
    if (!newest) return lines(noneFor("sleep", odd, `in the last ${LONGEST - 1} days`), await nightHint(call, today, odd), oddLine(odd));
    // A sleep of this evening counts to tomorrow. It mustn't hide last night
    let evening: string | undefined;
    if (newest > today) {
      const [slept] = await Promise.allSettled([nightsOf(call, newest, MORE)]);
      if (slept.status === "fulfilled") {
        evening = await details(call, newest, odd, slept.value);
        if (slept.value.night) return evening;
      } else {
        // It's only an extra beside last night
        if (!(slept.reason instanceof Tell) || !items[1]) throw slept.reason;
        evening = failedLine([{ day: newest, failed: slept.reason }], today);
      }
      newest = items[1];
    }
    // The night first: a limit that the activity meets would take it away
    const night = newest && (await details(call, newest, odd));
    if (newest === today) return lines(night, evening);
    // But told after what's missing, or it passes for last night
    return lines(`There's ${noRecord(`the night to ${longDay(today, today)}`, today, today, odd)}.${newest ? ` The newest before it is for ${longDay(newest, today)}.` : ""}`, await nightHint(call, today, odd), night, evening);
  }
  const { items: days, odd } = await sleepDays(call, period.from, period.last);
  const asked = daysOf(period).length;
  // The one day that was asked for, or today: more would take a request each
  const hinted = asked === 1 ? period.from : period.from <= today && period.to >= today ? today : undefined;
  if (!days.length) return lines([noneFor("sleep", odd), await noNight(call, period), tooOld(period, today)].filter(Boolean).join(" "), hinted && (await nightHint(call, hinted, odd)), oddLine(odd));
  if (asked === 1 && days.length === 1 && days[0] === period.from) return details(call, period.from, odd);
  const tried = await eachDay(days, (day) => nightsOf(call, day));
  const got = tried.flatMap((t) => ("got" in t ? [{ day: t.day, ...t.got }] : []));
  const missing = daysOf(period).filter((day) => !days.includes(day));
  const main = got.flatMap((g) => g.night ?? []);
  const allOdd = got.reduce((sum, g) => sum + g.odd, odd);
  const lacks = missing.includes(today) || got.some((g) => g.day === today && !g.night);
  const told = (some: typeof got) => some.flatMap((g) => sleptLines(shortDay(g.day, today), g, today, odd));
  return lines(
    `Nights to ${longSpan(period, today)}, by the day of waking:`,
    // What's missing of last night first, or an older one passes for it
    ...told(got.filter((g) => g.day >= today && !isEvening(g, today))),
    missing.includes(today) && `${shortDay(today, today)}: ${noRecord("the night", today, today, odd)}.`,
    lacks && (await nightHint(call, today, allOdd)),
    ...told(got.filter((g) => isEvening(g, today))),
    ...told(got.filter((g) => g.day < today)),
    main.length > 0 && averages(main),
    noneRecorded(missing.filter((day) => day !== today), today, odd, "night"),
    failedLine(tried, today),
    oddLine(allOdd),
  );
}

const MORE = ["original-sleep-result"];
/** `listOdd`: how many nights of the list couldn't be read */
async function details(call: Call, day: string, listOdd: number, slept?: Awaited<ReturnType<typeof nightsOf>>): Promise<string> {
  const { night, others, odd: its, without } = slept ?? (await nightsOf(call, day, MORE));
  const odd = its + listOdd;
  const title = `Night to ${weekday(day)} ${longDay(day, call.today)}`;
  const { today } = call;
  if (!night && !others.length) return lines(`${title}: ${noDetails(its)}`, oddLine(odd));
  return lines(
    `${title}: ${night ? oneNight(night, today) : `Polar has ${noRecord("this night", day, today, odd)}.`}`,
    !night && day <= today && (await nightHint(call, day, odd)),
    ...others.map(({ sleep, outside }) => `${outside ? "A sleep outside the night, which Polar counts to this day" : "Another sleep on that day"}: ${oneNight(sleep, today)}`),
    without,
    oddLine(odd),
  );
}
