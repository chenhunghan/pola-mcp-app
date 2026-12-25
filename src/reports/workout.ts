import { addDays, longDay, type Period } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Detailed, type Load, type Part, readDetailed, type Zone } from "../polar/read.js";
import { clockLength, count, distance, fixed, length, lines, noneFor, number, oddLine, parts, plain, tooOld } from "../say.js";
import { listed, midnight, noWorkout, PATH, pulse, Sports, workouts } from "./workouts.js";

const FEATURES = ["training-load-report", "laps", "hill-splits", "statistics", "zones", "pause-times", "strength-training-results", "comments"];
/** seen live by another project, together with the others */
const MORE = ["test-results"];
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
const zone = (z: Zone, i: number, unit: string): string => `${i + 1}${z.low !== undefined && z.high !== undefined ? ` (${number(z.low)}–${number(z.high)}${unit})` : ""}: ${z.time === undefined ? "?" : length(z.time)}`;
function swum(s: NonNullable<Part["swim"]>): string | undefined {
  const styles = s.styles.map((one) => `${plain(one.name)}${one.metres === undefined ? "" : ` ${distance(one.metres)}`}${one.swolf === undefined ? "" : `, SWOLF ${number(one.swolf)}`}`);
  const said = [parts(s.pools !== undefined && `${count(s.pools, "pool length")}${s.pool === undefined ? "" : ` of ${number(s.pool)} m`}`, s.strokes !== undefined && count(s.strokes, "stroke")), ...styles].filter(Boolean).join("; ");
  return said ? `Swimming: ${said}.` : undefined;
}
function partLines(part: Part): (string | false | undefined)[] {
  const paused = part.pauses.reduce((sum, s) => sum + s, 0);
  const sets = [...part.sets];
  return [
    part.zones.some((z) => z.time) && `Heart rate zones: ${part.zones.map((z, i) => zone(z, i, "")).join(", ")}.`,
    part.powerZones.some((z) => z.time) && `Power zones: ${part.powerZones.map((z, i) => zone(z, i, "")).join(", ")}.`,
    [part.power && `Power ${number(part.power.average)} W${part.power.most === undefined ? "" : ` (max ${number(part.power.most)})`}.`, part.cadence !== undefined && `Cadence ${number(part.cadence)}.`, part.peaks.power !== undefined && `Normalized power ${number(part.peaks.power)} W.`, part.peaks.intensity !== undefined && `Intensity factor ${fixed(part.peaks.intensity, 2)}.`, part.peaks.stress !== undefined && `Training stress score ${number(part.peaks.stress)}.`, part.runningIndex !== undefined && `Running Index ${number(part.runningIndex)}.`, part.pauses.length > 0 && `Paused ${length(paused)} in ${count(part.pauses.length, "pause")}.`].filter(Boolean).join(" "),
    part.rounds > 0 && `Strength: ${count(part.rounds, "round")}${sets.length ? `; ${sets.slice(0, 15).map(([name, n]) => `${name} ${count(n, "set")}`).join(", ")}` : ""}.`,
    [part.sprints !== undefined && `${count(part.sprints, "sprint")}.`, part.fuel && `Energy from fat ${number(part.fuel.fat)} %${part.fuel.carbo === undefined ? "" : `, carbohydrates ${number(part.fuel.carbo)} %`}.`].filter(Boolean).join(" "),
    part.swim && swum(part.swim),
    lapsOf(part),
  ];
}

function told(w: Detailed, sports: Sports, today: string): string {
  const sport = sports.name(w.sport);
  const one = w.parts.length === 1 ? w.parts[0] : undefined;
  const { cardio, muscle, perceived, felt } = w.loads;
  const loads = parts(load("cardio", cardio), load("muscle", muscle), load("perceived", perceived, felt));
  return lines(
    `${longDay(w.day, today)} ${w.clock}${w.name ? ` ${w.name}` : ""}: ${parts(sport, w.length === undefined ? "length not known" : length(w.length), w.metres !== undefined && distance(w.metres), one && pace(w.length, w.metres, sport), one?.climb !== undefined && `climb ${number(one.climb)} m`, one?.descent !== undefined && `descent ${number(one.descent)} m`, w.kcal !== undefined && `${number(w.kcal)} kcal`)}.`,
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
    w.test && `Performance test (${w.test.kind}): ${parts(w.test.vo2max !== undefined && `VO2max ${number(w.test.vo2max)}`, w.test.level && plain(w.test.level), w.test.speed !== undefined && `maximum aerobic speed ${fixed(w.test.speed)} km/h`, w.test.power !== undefined && `maximum aerobic power ${number(w.test.power)} W`, w.test.threshold !== undefined && `functional threshold power ${number(w.test.threshold)} W${w.test.before === undefined ? "" : ` (before: ${number(w.test.before)})`}`) || "result not given"}.`,
    w.feeling !== undefined && `The person's feeling: ${fixed(w.feeling, 2)} on a scale from 0 to 1. Polar doesn't say here which end is the better one.`,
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
  const { body, without } = await call.getMore("workouts", PATH, [["from", midnight(day)], ["to", midnight(addDays(day, 1))], ...FEATURES.map((f) => ["features", f])], MORE);
  const detailed = readDetailed(body);
  const odd = detailed.odd + listOdd;
  const all = detailed.items.filter((w) => w.day === day);
  if (!all.length) {
    const period: Period = { from: day, to: day, last: day };
    return lines([noneFor("workouts", odd, `for ${longDay(day, today)}`, "workouts"), await noWorkout(call, period), tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  const sports = await Sports.of(call);
  const one = id ? all.find((w) => w.id === id) : all.length === 1 ? all[0] : undefined;
  if (one) return lines(told(one, sports, today), without, sports.note, oddLine(odd));
  return lines(id ? `There's no workout with this id on ${longDay(day, today)}. That day has:` : `${longDay(day, today)} has ${count(all.length, "workout")}. Ask again with the id of one:`, ...all.map((w) => listed(w, sports, today)), sports.note, oddLine(odd));
}
