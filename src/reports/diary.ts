import { longSpan, type Period, shortDay } from "../days.js";
import type { Call } from "../polar/client.js";
import type { Found } from "../polar/read.js";
import { type Body, DIARY, type Entry, readDiary } from "../polar/read-more.js";
import { count, daysOnly, fixed, helpWithReason, inPieces, length, lines, noneFor, number, oddLine, parts, signed, tooOld } from "../say.js";
import { midnight } from "./workouts.js";

/** docs: the longest time, with everything in it */
const LONGEST = 90;
const MOST = 25;

async function diary(call: Call, from: string, last: string): Promise<Found<Entry>> {
  const features = Object.values(DIARY).map((name) => ["features", name]);
  // seen live: a date and a time, as for workouts
  const { items, odd } = await inPieces(from, last, LONGEST, async (w) => readDiary(await call.get("diary", "/calendar/list", [["from", midnight(w.from)], ["to", midnight(w.to)], ...features])), (e) => e.day);
  const at = (e: Entry) => `${e.day} ${e.clock.padStart(5, "0")}`;
  return { items: items.toSorted((a, b) => (at(a) < at(b) ? 1 : -1)), odd };
}

/** "height 178 cm, resting heart rate 52". Only what's there */
export const bodyOf = (b: Body): string =>
  parts(
    b.height !== undefined && `height ${number(b.height)} cm`,
    b.weight !== undefined && `weight ${fixed(b.weight)} kg`,
    b.most !== undefined && `maximum heart rate ${number(b.most)}`,
    b.resting !== undefined && `resting heart rate ${number(b.resting)}`,
    b.aerobic !== undefined && `aerobic threshold ${number(b.aerobic)} bpm`,
    b.anaerobic !== undefined && `anaerobic threshold ${number(b.anaerobic)} bpm`,
    b.vo2max !== undefined && `VO2max ${number(b.vo2max)}`,
    b.threshold !== undefined && `functional threshold power ${number(b.threshold)} W`,
    b.sleepGoal !== undefined && `sleep goal ${length(b.sleepGoal)}`,
  );

function weights(all: Entry[], today: string): string | undefined {
  const known = all.flatMap(({ day, weight }) => (weight === undefined ? [] : [{ day, weight }]));
  const [newest, oldest] = [known[0], known.at(-1)];
  if (!newest || !oldest) return undefined;
  const shown = known.slice(0, MOST).map((w) => `${shortDay(w.day, today)} ${fixed(w.weight)} kg`).join(", ");
  return `Weight: ${shown}${known.length > MOST ? `, and ${known.length - MOST} earlier ones, the first ${fixed(oldest.weight)} kg on ${shortDay(oldest.day, today)}` : ""}.${known.length > 1 ? ` From the first to the newest: ${signed(newest.weight - oldest.weight)} kg.` : ""}`;
}
function said(name: string, all: Entry[], of: (e: Entry) => string | undefined, today: string): string | undefined {
  const known = all.flatMap((e) => of(e) ? [`${shortDay(e.day, today)} ${of(e)}`] : []);
  if (!known.length) return undefined;
  return `${name}: ${known.slice(0, MOST).join("; ")}${known.length > MOST ? `; and ${known.length - MOST} earlier. Ask for fewer days to see them` : ""}.`;
}

export async function diaryReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const { items, odd } = await diary(call, period.from, period.last);
  if (!items.length) {
    const why = await helpWithReason({ today, period, longest: LONGEST, what: "entry in the diary", seen: "", newest: async (from, last) => daysOnly(await diary(call, from, last)) });
    return lines([noneFor("diary entries", odd, undefined, "diary"), why, tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  const empty = items.filter((e) => Object.values({ ...e, day: undefined, clock: undefined, body: e.body && bodyOf(e.body) }).every((v) => !v)).length;
  return lines(
    `Diary, ${longSpan(period, today)}:`,
    weights(items, today),
    said("Feeling that day, on Polar's scale of awesome, great, okay, not good and bad", items, (e) => e.feeling, today),
    said("Recovery, as the person rated it", items, (e) => e.recovery, today),
    said("Notes", items, (e) => e.note, today),
    said("Feedback", items, (e) => e.feedback, today),
    said("Body values, as they were saved", items, (e) => e.body && bodyOf(e.body), today),
    empty > 0 && `${count(empty, "entry", "entries")} without a value.`,
    oddLine(odd),
  );
}
