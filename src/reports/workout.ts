import { addDays, longDay, type Period } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Detailed, type Load, type Part, readDetailed } from "../polar/read.js";
import { clockLength, count, distance, length, lines, noneFor, number, oddLine, parts, plain, tooOld } from "../say.js";
import { listed, midnight, noWorkout, PATH, pulse, Sports, workouts } from "./workouts.js";

const FEATURES = ["training-load-report", "laps", "hill-splits", "statistics", "zones", "pause-times", "strength-training-results", "comments"];
const MOST_LAPS = 40;
/** Someone who is faster than this isn't told a pace */
const FAST_KMH = 16;

/** From distance and time, since the units of Polar's own statistics aren't given */
function pace(seconds: number | undefined, metres: number | undefined, sport: string): string | undefined {
  if (!seconds || !metres || metres < 50) return undefined;
  const kmh = (metres / seconds) * 3.6;
  if (/swim/i.test(sport)) return `${clockLength(seconds / (metres / 100))} per 100 m`;
  return kmh > FAST_KMH || /cycl|bik|ski|row|skat/i.test(sport) ? `${kmh.toFixed(1)} km/h` : `${clockLength(seconds / (metres / 1000))} a km`;
}

const load = (name: string, l: Load | undefined, more?: string): string | undefined => {
  const words = [l?.level && plain(l.level), more && `“${plain(more)}”`].filter(Boolean).join(", ");
  return l && `${name} ${number(l.value)}${words ? ` (${words})` : ""}`;
};
function lapsOf(part: Part): string | undefined {
  if (part.laps.length < 2) return undefined;
  const shown = part.laps.slice(0, MOST_LAPS).map((lap, i) => `${i + 1}. ${parts([lap.metres !== undefined && distance(lap.metres), lap.length === undefined ? "?" : clockLength(lap.length)].filter(Boolean).join(" "), lap.pulse !== undefined && `pulse ${number(lap.pulse)}`)}`);
  return `Laps: ${shown.join(" · ")}${part.laps.length > MOST_LAPS ? ` · and ${part.laps.length - MOST_LAPS} more laps that aren't shown` : ""}.`;
}
function partLines(part: Part): (string | false | undefined)[] {
  const paused = part.pauses.reduce((sum, s) => sum + s, 0);
  const sets = [...part.sets];
  return [
    part.zones.some((z) => z) && `Heart rate zones: ${part.zones.map((z, i) => `${i + 1}: ${z === undefined ? "?" : length(z)}`).join(", ")}.`,
    [part.power && `Power ${number(part.power.average)} W${part.power.most === undefined ? "" : ` (max ${number(part.power.most)})`}.`, part.cadence !== undefined && `Cadence ${number(part.cadence)}.`, part.runningIndex !== undefined && `Running Index ${number(part.runningIndex)}.`, part.pauses.length > 0 && `Paused ${length(paused)} in ${count(part.pauses.length, "pause")}.`].filter(Boolean).join(" "),
    part.rounds > 0 && `Strength: ${count(part.rounds, "round")}${sets.length ? `; ${sets.slice(0, 15).map(([name, n]) => `${name} ${count(n, "set")}`).join(", ")}` : ""}.`,
    lapsOf(part),
  ];
}

function told(w: Detailed, sports: Sports, today: string): string {
  const sport = sports.name(w.sport);
  const one = w.parts.length === 1 ? w.parts[0] : undefined;
  const { cardio, muscle, perceived, felt } = w.loads;
  const loads = parts(load("cardio", cardio), load("muscle", muscle), load("perceived", perceived, felt));
  return lines(
    `${longDay(w.day, today)} ${w.clock}${w.name ? ` ${w.name}` : ""}: ${parts(sport, w.length === undefined ? "length not known" : length(w.length), w.metres !== undefined && distance(w.metres), one && pace(w.length, w.metres, sport), one?.climb !== undefined && `climb ${number(one.climb)} m`, w.kcal !== undefined && `${number(w.kcal)} kcal`)}.`,
    pulse(w) && `${pulse(w)![0]!.toUpperCase()}${pulse(w)!.slice(1)}.`,
    loads ? `Load: ${loads}.` : w.load !== undefined ? `Training load ${number(w.load)}. Polar gave no more about it.` : "Load not given.",
    [w.benefit && `Polar's feedback: ${plain(w.benefit)}.`, w.recovery !== undefined && `Recovery time ${length(w.recovery)}.`].filter(Boolean).join(" "),
    w.hills && `Hills: ${parts(w.hills.up !== undefined && `${number(w.hills.up)} up${w.hills.upMetres ? ` (${distance(w.hills.upMetres)})` : ""}`, w.hills.down !== undefined && `${number(w.hills.down)} down${w.hills.downMetres ? ` (${distance(w.hills.downMetres)})` : ""}`) || "not given"}.`,
    ...(one
      ? partLines(one)
      : w.parts.flatMap((part, i) => [
          `Part ${i + 1}: ${parts(sports.name(part.sport), part.length !== undefined && length(part.length), part.metres !== undefined && distance(part.metres), pace(part.length, part.metres, sports.name(part.sport)), part.climb !== undefined && `climb ${number(part.climb)} m`)}.`,
          ...partLines(part),
        ])),
    w.note && `Note: ${w.note}`,
    ...w.comments.slice(0, 5).map((c) => `Comment ${c}`),
  );
}

/** `day`: undefined for the newest workout. There's no request by id, so its day is needed. */
export async function workoutReport(call: Call, day: string | undefined, id: string | undefined): Promise<string> {
  const { today } = call;
  let listOdd = 0;
  if (!day) {
    const { items, odd } = await workouts(call, addDays(today, -89), addDays(today, 1));
    const found = id ? items.find((w) => w.id === id) : items[0];
    if (!found) return lines(id ? "No workout with this id was found in the last 90 days. Give its day too, as watch_workouts shows it." : noneFor("workouts", odd, "in the last 90 days", "workouts"), oddLine(odd));
    listOdd = odd;
    [day, id] = [found.day, found.id];
  }
  const detailed = readDetailed(await call.get("workouts", PATH, [["from", midnight(day)], ["to", midnight(addDays(day, 1))], ...FEATURES.map((f) => ["features", f])]));
  const odd = detailed.odd + listOdd;
  const all = detailed.items.filter((w) => w.day === day);
  if (!all.length) {
    const period: Period = { from: day, to: day, last: day };
    return lines([noneFor("workouts", odd, `for ${longDay(day, today)}`, "workouts"), await noWorkout(call, period), tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  const sports = await Sports.of(call);
  const one = id ? all.find((w) => w.id === id) : all.length === 1 ? all[0] : undefined;
  if (one) return lines(told(one, sports, today), sports.note, oddLine(odd));
  return lines(id ? `There's no workout with this id on ${longDay(day, today)}. That day has:` : `${longDay(day, today)} has ${count(all.length, "workout")}. Ask again with the id of one:`, ...all.map((w) => listed(w, sports, today)), sports.note, oddLine(odd));
}
