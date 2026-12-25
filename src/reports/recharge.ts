import { daysOf, longSpan, type Period, shortDay } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Found, type Recharge, readRecharges } from "../polar/read.js";
import { averageOf, count, daysOnly, fixed, helpWithReason, inPieces, lines, noneFor, noneRecorded, number, oddLine, signed, tooOld } from "../say.js";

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

export async function rechargeReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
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
