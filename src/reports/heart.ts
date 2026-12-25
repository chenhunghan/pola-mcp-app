import { addDays, localOf, longDay, longSpan, type Period, shortDay, startOf, two } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Beats, readBeats } from "../polar/read.js";
import { eachDay, failedLine, lines, noneFor, noneRecorded, number, oddLine, tooOld } from "../say.js";
import { daysToAsk } from "./activity.js";

interface Day {
  day: string;
  samples: { clock: string; rate: number }[];
  devices: number;
}
async function beatsOf(call: Call, day: string): Promise<{ beats: Day | undefined; odd: number }> {
  const { items, odd } = readBeats(await call.get("heart", "/continuous-samples", [["from", day], ["to", addDays(day, 1)], ["features", "heart-rate-samples"]]));
  const its = items.filter((b: Beats) => b.day === day && b.samples.length);
  const from = startOf(day, call.zone);
  const samples = its.flatMap((b) => b.samples).toSorted((a, b) => a.ms - b.ms);
  // By the clock, so that hours are right on a day when it changes
  return { beats: samples.length ? { day, devices: its.length, samples: samples.map(({ ms, rate }) => ({ clock: localOf(from + ms, call.zone).clock, rate })) } : undefined, odd };
}
const range = (rates: number[]): string => {
  const [least, most] = [Math.min(...rates), Math.max(...rates)].map(number);
  return least === most ? `${least}` : `${least}–${most}`;
};
const average = (rates: number[]): string => number(rates.reduce((sum, r) => sum + r, 0) / rates.length);
function summary({ samples }: Day): string {
  const rates = samples.map((s) => s.rate);
  const lowest = Math.min(...rates);
  return `${range(rates)}, lowest at ${samples.find((s) => s.rate === lowest)?.clock}`;
}
function hours({ samples }: Day): string {
  const by = new Map<number, number[]>();
  for (const { clock, rate } of samples) by.set(parseInt(clock, 10), [...(by.get(parseInt(clock, 10)) ?? []), rate]);
  return [...by].map(([hour, rates]) => `${two(hour)}–${two(hour + 1)}: ${range(rates)}${rates.length > 1 ? `, average ${average(rates)}` : ""}`).join(" · ");
}

export async function heartReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const tried = await eachDay(daysToAsk(call, period), (day) => beatsOf(call, day));
  const got = tried.flatMap((t) => ("got" in t ? [{ day: t.day, ...t.got }] : []));
  const days = got.flatMap((g) => g.beats ?? []);
  const odd = got.reduce((sum, g) => sum + g.odd, 0);
  if (!days.length) return lines([noneFor("heart rate", odd, got.length < tried.length ? "for the days that could be loaded" : undefined), tooOld(period, today)].filter(Boolean).join(" "), failedLine(tried, today), oddLine(odd));
  const until = (d: Day) => (d.day >= today ? `, until ${d.samples.at(-1)?.clock}` : "");
  const missing = got.filter((g) => !g.beats && g.day <= period.to).map((g) => g.day);
  return lines(
    ...(days.length === 1 && days[0] ? [`${longDay(days[0].day, today)}${until(days[0])}: ${summary(days[0])}.`, hours(days[0])] : [`Heart rate, ${longSpan(period, today)}:`, ...days.map((d) => `${shortDay(d.day, today)}${until(d)}: ${summary(d)}, average ${average(d.samples.map((s) => s.rate))}`)]),
    "Averages are of the watch's samples, which aren't evenly spread. The lowest isn't a resting heart rate.",
    days.some((d) => d.devices > 1) && "The samples come from more than one device.",
    noneRecorded(missing, today, odd),
    failedLine(tried, today),
    oddLine(odd),
  );
}
