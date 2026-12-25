import { addDays, daysOf, longSpan, type Period, shortDay } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Course, type Found, type Recharge, readRecharges } from "../polar/read.js";
import { averageOf, count, daysOnly, fixed, helpWithReason, inPieces, length, lines, noneFor, noneRecorded, number, oddLine, signed, tooOld } from "../say.js";

/** docs: the longest time, values included */
export const LONGEST = 28;
/** v3's docs name the six */
export const LEVELS = ["very poor", "poor", "compromised", "OK", "good", "very good"];

export async function recharges(call: Call, from: string, last: string): Promise<Found<Recharge>> {
  const { items, odd } = await inPieces(from, last, LONGEST, async (w) => readRecharges(await call.get("recharge", "/nightly-recharge-results", [["from", w.from], ["to", w.to]])), (r) => r.day);
  return { items: items.toSorted((a, b) => (a.day < b.day ? 1 : -1)), odd };
}

/** "OK (4 of 6)" */
export const level = (r: Recharge): string => (r.level === undefined ? "result not known" : `${LEVELS[Math.round(r.level) - 1]} (${Math.round(r.level)} of 6)`);
/** "HRV 41 ms, usual 38" */
export const hrv = (r: Recharge): string | undefined => (r.hrv === undefined ? undefined : `HRV ${number(r.hrv)} ms${r.usualHrv === undefined ? "" : `, usual ${number(r.usualHrv)}`}`);
const line = (r: Recharge): string =>
  [`${level(r)}.`, r.ans !== undefined && `ANS charge ${signed(r.ans)}.`, hrv(r) && `${hrv(r)}.`, r.pulse !== undefined && `Pulse ${number(r.pulse)}.`, r.breathing !== undefined && `Breathing ${fixed(r.breathing)} a minute.`].filter(Boolean).join(" ");

/** docs: against the person's own usual */
export const AGAINST = ["much below", "below", "about", "above", "much above"];
const HALF_HOUR = 1800;
const MOST_STRETCHES = 4;
/** "from 23:41, averages of 30 min each: 38, 41". A half hour without a value is a dash */
function stretch({ start, every, values }: Course, digits: number): string {
  const size = Math.max(1, Math.round(HALF_HOUR / every));
  const parts = Array.from({ length: Math.min(24, Math.ceil(values.length / size)) }, (_, i) => averageOf(values.slice(i * size, (i + 1) * size)).average);
  return `from ${start.clock}, averages of ${length(size * every)} each: ${parts.map((v) => (v === undefined ? "–" : fixed(v, digits))).join(", ")}`;
}
const course = (all: Course[], digits: number): string => `${all.slice(0, MOST_STRETCHES).map((c) => stretch(c, digits)).join("; ")}${all.length > MOST_STRETCHES ? `; and ${count(all.length - MOST_STRETCHES, "more stretch", "more stretches")} not shown` : ""}`;
/** One night with all that Polar has of it */
async function oneNight(call: Call, day: string): Promise<string | undefined> {
  const { body, without } = await call.getMore("recharge", "/nightly-recharge-results", [["from", day], ["to", addDays(day, 1)]], ["samples"]);
  const { items, odd } = readRecharges(body);
  const r = items.find((i) => i.day === day);
  if (!r) return undefined;
  return lines(
    `Nightly Recharge, ${longSpan({ from: day, to: day }, call.today)}: ${line(r)}`,
    r.against !== undefined && `ANS charge is ${AGAINST[Math.round(r.against) - 1]} the person's usual.`,
    r.usualHrv !== undefined && r.spread !== undefined && `The usual HRV goes from about ${number(Math.max(0, r.usualHrv - r.spread))} to ${number(r.usualHrv + r.spread)} ms (one standard deviation).`,
    r.courses.hrv.length > 0 && `HRV in ms through the night, ${course(r.courses.hrv, 0)}.`,
    r.courses.breathing.length > 0 && `Breaths a minute, ${course(r.courses.breathing, 1)}.`,
    r.tips.length > 0 && `Polar's tips: ${r.tips.join(" ")}`,
    without,
    oddLine(odd),
  );
}

export async function rechargeReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  if (period.from === period.to) {
    const one = await oneNight(call, period.from);
    if (one) return one;
  }
  const { items, odd } = await recharges(call, period.from, period.last);
  if (!items.length) {
    const why = await helpWithReason({ today, period, longest: LONGEST, what: "Nightly Recharge", newest: async (from, last) => daysOnly(await recharges(call, from, last)) });
    return lines([noneFor("Nightly Recharge", odd), why, tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  const newest = items[0]!;
  const days = [...daysOf(period).filter((day) => day > newest.day), ...daysOf({ from: period.from, to: newest.day })];
  const short = days.length > 28;
  const missing = days.filter((day) => !items.some((r) => r.day === day));
  const heart = averageOf(items.map((r) => r.hrv));
  return lines(
    `Nightly Recharge, ${longSpan(period, today)}:`,
    ...items.map((r) => `${shortDay(r.day, today)}: ${short ? [`${level(r)}`, hrv(r)].filter(Boolean).join(", ") : line(r)}`),
    heart.average !== undefined && heart.of > 1 && `Average HRV ${number(heart.average)} ms (${count(heart.of, "night")}).`,
    noneRecorded(missing, today, odd),
    newest.tips.length > 0 && `Polar's tips for ${shortDay(newest.day, today)}: ${newest.tips.join(" ")}`,
    oddLine(odd),
  );
}
