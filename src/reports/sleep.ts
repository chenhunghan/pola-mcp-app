import { addDays, daysOf, longDay, longSpan, type Period, shortDay, weekday } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Found, type Night, readNights, readSleepDays } from "../polar/read.js";
import { AGAINST } from "./recharge.js";
import { averageOf, count, eachDay, failedLine, fixed, helpWithReason, inPieces, length, lines, noneFor, noneRecorded, number, oddLine, parts, plain, tooOld } from "../say.js";

/** docs: the longest time without features, which gives only the days */
export const LONGEST = 30;

export async function sleepDays(call: Call, from: string, last: string): Promise<Found<string>> {
  const { items, odd } = await inPieces(from, last, LONGEST, async (w) => readSleepDays(await call.get("sleep", "/sleeps", [["from", w.from], ["to", w.to]])), (day) => day);
  return { items: [...new Set(items)].toSorted().reverse(), odd };
}
/** A day can have more than one: a nap, or two devices */
export async function nightsOf(call: Call, day: string, more: string[] = []): Promise<{ nights: Night[]; odd: number; without?: string | undefined }> {
  const features = ["sleep-result", "sleep-evaluation", "sleep-score"].map((name) => ["features", name]);
  const { body, without } = await call.getMore("sleep", "/sleeps", [["from", day], ["to", addDays(day, 1)], ...features], more);
  const { items, odd } = readNights(body);
  // The longest is the night
  return { nights: items.filter((n) => n.day === day).toSorted((a, b) => (b.asleep ?? 0) - (a.asleep ?? 0)), odd, without };
}
export const noNight = (call: Call, period: Period): Promise<string | undefined> => helpWithReason({ today: call.today, period, longest: LONGEST, what: "night", newest: (from, last) => sleepDays(call, from, last) });

const bed = (n: Night): string | undefined => (n.start && n.end ? `${n.start.clock}–${n.end.clock}` : undefined);
/** From the moments, so that it's right in a night when the clocks change */
const inBed = (n: Night): number | undefined => (n.start?.at !== undefined && n.end?.at !== undefined && n.end.at > n.start.at ? (n.end.at - n.start.at) / 1000 : undefined);
/** "asleep 7 h 12 min, in bed 23:08–6:49" */
function asleep(n: Night): string {
  if (n.asleep !== undefined) return parts(`asleep ${length(n.asleep)}`, bed(n) && `in bed ${bed(n)}`);
  const span = inBed(n);
  return parts(bed(n) && `in bed ${bed(n)}${span === undefined ? "" : ` (${length(span)})`}`, "time asleep not known");
}
const RATINGS: Record<string, string> = { SLEPT_BAD: "bad", SLEPT_QUITE_BAD: "quite bad", SLEPT_NEITHER_BAD_NOR_WELL: "neither good nor bad", SLEPT_QUITE_WELL: "quite good", SLEPT_WELL: "good" };

function oneNight(n: Night): string {
  const { stages } = n;
  const known = stages && [["Light", stages.light], ["deep", stages.deep], ["REM", stages.rem]].flatMap(([name, value]) => (value === undefined ? [] : [`${name} ${length(Number(value))}`]));
  const awake = n.awake !== undefined && `awake ${length(n.awake)}${n.interruptions === undefined ? "" : ` in ${count(n.interruptions, "interruption")}`}`;
  return lines(
    `${asleep(n)}.${n.score === undefined ? "" : ` Score ${number(n.score)} of 100.`}`,
    n.lengthOnly ? "Polar measured only the length of this sleep, no stages." : known ? `${parts(...known, awake)}.` : `Polar gave no stages for this night.${awake ? ` ${awake[0]!.toUpperCase()}${awake.slice(1)}.` : ""}`,
    [n.efficiency !== undefined && `Efficiency ${number(n.efficiency)} %.`, n.goal !== undefined && `Goal ${length(n.goal)}.`, n.rating && `The person rated it: ${RATINGS[n.rating] ?? plain(n.rating)}.`].filter(Boolean).join(" "),
    [n.against !== undefined && n.score !== undefined && `The score is ${AGAINST[Math.round(n.against) - 1]} the person's usual.`, n.scores.length > 0 && `Its parts, of 100 each: ${n.scores.map(([name, value]) => `${name} ${number(value)}`).join(", ")}.`].filter(Boolean).join(" "),
    [n.continuity !== undefined && `Continuity ${fixed(n.continuity)} of 5.`, n.long !== undefined && `Long interruptions: ${n.long || "none"}.`, n.cycles !== undefined && `${count(n.cycles, "sleep cycle")}.`].filter(Boolean).join(" "),
    n.batteryRanOut && "The watch's battery ran out, so the end may be missing.",
    n.edited && `The person changed this night's times in Flow.${n.before ? ` Before, it was ${n.before.start.clock}–${n.before.end.clock}.` : ""}`,
  );
}
/** "asleep 7 h 12 min, 23:08–6:49, score 78" */
export const shortNight = (n: Night): string =>
  parts(n.asleep === undefined ? "time asleep not known" : `asleep ${length(n.asleep)}`, bed(n), n.score !== undefined && `score ${number(n.score)}`, n.stages?.deep !== undefined && `deep ${length(n.stages.deep)}`, n.stages?.rem !== undefined && `REM ${length(n.stages.rem)}`, n.lengthOnly && "only the length measured", n.batteryRanOut && "battery ran out", n.edited && "times changed by the person");

export function averages(nights: Night[]): string {
  const [time, score] = [averageOf(nights.map((n) => n.asleep)), averageOf(nights.map((n) => n.score))];
  return `Average: ${parts(time.average === undefined ? "time asleep not known" : `asleep ${length(time.average)} (${count(time.of, "night")})`, score.average !== undefined && `score ${number(score.average)} (${count(score.of, "night")})`)}.`;
}

/** `days`: undefined for the newest night. */
export async function sleepReport(call: Call, period: Period | undefined): Promise<string> {
  const { today } = call;
  if (!period) {
    const { items, odd } = await sleepDays(call, addDays(today, 2 - LONGEST), addDays(today, 1));
    const [newest] = items;
    if (!newest) return lines(noneFor("sleep", odd, `in the last ${LONGEST - 1} days`), oddLine(odd));
    const old = newest < today && (odd ? "This is the newest night that could be read." : `There's no night to ${longDay(today, today)} yet: this is the newest at Polar.`);
    return lines(await details(call, newest, odd), old);
  }
  const { items: days, odd } = await sleepDays(call, period.from, period.last);
  const asked = daysOf(period).length;
  if (!days.length) return lines([noneFor("sleep", odd), await noNight(call, period), tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  if (asked === 1 && days.length === 1) return details(call, days[0]!, odd);
  const tried = await eachDay(days, (day) => nightsOf(call, day));
  const got = tried.flatMap((t) => ("got" in t ? [{ day: t.day, ...t.got }] : []));
  const missing = daysOf(period).filter((day) => !days.includes(day));
  const main = got.flatMap((g) => g.nights.slice(0, 1));
  return lines(
    `Nights to ${longSpan(period, today)}, by the day of waking:`,
    ...got.flatMap((g) => g.nights.map((n, i) => `${shortDay(g.day, today)}${i ? ", another sleep" : ""}: ${shortNight(n)}.`)),
    main.length > 0 && averages(main),
    noneRecorded(missing, today, odd, "night"),
    // A day that the list has, and whose details came back empty
    got.some((g) => !g.nights.length) && `Without details: ${got.filter((g) => !g.nights.length).map((g) => shortDay(g.day, today)).join(", ")}.`,
    failedLine(tried, today),
    oddLine(got.reduce((sum, g) => sum + g.odd, odd)),
  );
}

/** `listOdd`: how many nights of the list couldn't be read */
async function details(call: Call, day: string, listOdd: number): Promise<string> {
  const { nights, odd: its, without } = await nightsOf(call, day, ["original-sleep-result"]);
  const odd = its + listOdd;
  const title = `Night to ${weekday(day)} ${longDay(day, call.today)}`;
  if (!nights.length) return lines(`${title}: Polar lists it, but gave no details.`, oddLine(odd));
  return lines(...nights.map((n, i) => `${i ? "Another sleep on that day" : title}: ${oneNight(n)}`), without, oddLine(odd));
}
