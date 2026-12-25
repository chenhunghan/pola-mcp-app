import { addDays, longSpan, type Period, shortDay, windows } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Found, readWarmth, type Warmth } from "../polar/read.js";
import { averageOf, count, daysOnly, fixed, helpWithReason, lines, noneFor, oddLine, signed, tooOld } from "../say.js";

/** docs: the longest time */
const LONGEST = 90;
/** With fewer other nights an average says little */
const LEAST = 5;

async function measured(call: Call, from: string, last: string): Promise<Found<Warmth>> {
  // Polar may go by when a measurement began, which for a night is the evening before
  const pieces = await Promise.all(windows(addDays(from, -1), last, LONGEST).map(async (w) => readWarmth(await call.get("temperature", "/temperature-measurements", [["from", w.from], ["to", w.to]]))));
  // Not by day, as others are: by which day Polar goes isn't known. One that two pieces have is taken once
  const once = new Map(pieces.flatMap((p) => p.items).map((w) => [`${w.began} ${w.core}`, w]));
  return { items: [...once.values()].filter((w) => w.day >= from && w.day <= last), odd: pieces.reduce((sum, p) => sum + p.odd, 0) };
}
/** One value for each day, the newest first */
function byDay(items: Warmth[]): { day: string; degrees: number }[] {
  return [...new Set(items.map((w) => w.day))].toSorted().reverse().flatMap((day) => {
    const { average } = averageOf(items.filter((w) => w.day === day).flatMap((w) => w.degrees));
    return average === undefined ? [] : [{ day, degrees: average }];
  });
}

export async function temperatureReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const { items, odd } = await measured(call, period.from, period.last);
  const [skin, core] = [byDay(items.filter((w) => !w.core)), byDay(items.filter((w) => w.core))];
  if (!skin.length && !core.length) {
    if (items.length) return lines(`Polar lists temperatures for ${longSpan(period, today)}, but gave no values.`, oddLine(odd));
    const why = await helpWithReason({ today, period, longest: LONGEST, what: "temperature", newest: async (from, last) => daysOnly(await measured(call, from, last)) });
    return lines([noneFor("temperatures", odd), why, tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  const line = ({ day, degrees }: { day: string; degrees: number }): string => {
    const others = averageOf(skin.filter((s) => s.day !== day).map((s) => s.degrees));
    return `${shortDay(day, today)} ${fixed(degrees)} °C${others.average !== undefined && others.of >= LEAST ? ` (${signed(degrees - others.average)})` : ""}`;
  };
  return lines(
    skin.length > 0 && `Skin, nights by the day of waking: ${skin.map(line).join(", ")}.`,
    skin.length > LEAST ? `In brackets: against the average of the ${skin.length - 1} other nights here.` : skin.length > 0 && `Only ${count(skin.length, "night")}: too few to compare with.`,
    skin.length > 0 && "Skin temperature isn't body temperature, and doesn't show a fever.",
    core.length > 0 && `Core, averages by day: ${core.map(({ day, degrees }) => `${shortDay(day, today)} ${fixed(degrees)} °C`).join(", ")}.`,
    oddLine(odd),
  );
}
