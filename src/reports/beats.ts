import { addDays, isDay, localOf, longDay, shortDay, startOf, two } from "../days.js";
import type { Call } from "../polar/client.js";
import type { Found } from "../polar/read.js";
import { goodBeats, MOST_ERROR, readPulseDays, readPulses } from "../polar/read-more.js";
import { helpWithReason, lines, noneFor, number, oddLine, tooOld } from "../say.js";
import { Tell } from "../tell.js";

/** docs: the longest time without features, which gives only the days */
const LONGEST = 90;
/** Pairs of beats: with fewer, the result is chance */
const LEAST = 30;
const QUARTER = 900_000;
const PATH = "/ppi-samples";

const daysWith = async (call: Call, from: string, last: string): Promise<Found<string>> => readPulseDays(await call.get("beats", PATH, [["from", from], ["to", addDays(last, 1)]]));

/** Beats, added up as they come */
class Sum {
  beats = 0;
  /** Of those, the ones for which Polar doesn't say how wrong they may be */
  unsure = 0;
  private lengths = 0;
  pairs = 0;
  private squares = 0;
  add(length: number, before: number, sure: boolean): void {
    this.beats++;
    if (!sure) this.unsure++;
    this.lengths += length;
    // 0: the one before isn't known
    if (!before) return;
    this.pairs++;
    this.squares += (length - before) ** 2;
  }
  static of(all: Iterable<Sum>): Sum {
    const sum = new Sum();
    for (const one of all) {
      sum.beats += one.beats;
      sum.unsure += one.unsure;
      sum.lengths += one.lengths;
      sum.pairs += one.pairs;
      sum.squares += one.squares;
    }
    return sum;
  }
  get enough(): boolean {
    return this.pairs >= LEAST;
  }
  get rmssd(): string {
    return number(Math.sqrt(this.squares / this.pairs));
  }
  get pulse(): string {
    return number(60_000 / (this.lengths / this.beats));
  }
}

interface Part {
  day: string;
  /** In minutes of the day, by the clock. The end isn't included */
  from: number;
  to: number;
}
interface Device {
  /** By part of the stretch, and in that by hour */
  parts: Map<number, Sum>[];
  /** How many beats Polar gave for the stretch's days, the ones that aren't good too */
  given: number;
}

/** Minutes of the day by the clock, from milliseconds since it began */
function clockOf(day: string, zone: string): (ms: number) => number {
  const start = startOf(day, zone);
  if (startOf(addDays(day, 1), zone) - start === 86_400_000) return (ms) => ms / 60_000;
  // A day when the clock changes. It never does within a quarter of an hour, so it's asked once for each
  const quarters: number[] = [];
  return (ms) => {
    const n = Math.floor(ms / QUARTER);
    const known = (quarters[n] ??= ((clock) => Number(clock[0]) * 60 + Number(clock[1]))(localOf(start + n * QUARTER, zone).clock.split(":")));
    return known + (ms - n * QUARTER) / 60_000;
  };
}
/** In one pass, since a day can have 100,000. Only two beats that follow each other make a pair */
function add(beats: unknown[], { from, to }: Part, minuteAt: (ms: number) => number, hours: Map<number, Sum>): void {
  let [hour, sum] = [-1, new Sum()];
  // The good beat before, when it's in the stretch too
  let [lastAt, last] = [0, 0];
  goodBeats(beats, (at, length, sure) => {
    const minute = minuteAt(at);
    if (minute < from || minute >= to) return;
    const now = Math.floor(minute / 60);
    if (now !== hour) {
      hour = now;
      sum = hours.get(hour) ?? new Sum();
      hours.set(hour, sum);
    }
    const gap = at - lastAt;
    sum.add(length, last && gap > 0 && gap <= 1.25 * Math.max(length, last) ? last : 0, sure);
    [lastAt, last] = [at, length];
  });
}

function minutes(clock: string): number {
  const [, h = "", m = ""] = /^(\d{1,2})[:.](\d\d)$/.exec(clock.trim()) ?? [];
  const all = Number(h) * 60 + Number(m);
  if (!h || all > 1440 || Number(m) > 59) throw new Tell(`“${clock.slice(0, 20)}” isn't a time. Give it as HH:MM, such as 23:30.`);
  return all;
}
/** `day` is the one of the end: a stretch that begins later than it ends began the evening before */
function partsOf(day: string, start: string | undefined, end: string | undefined): Part[] {
  const [from, to] = [start === undefined ? 0 : minutes(start), end === undefined ? 1440 : minutes(end)];
  if (from === to) throw new Tell("The stretch begins and ends at the same time.");
  if (from < to) return [{ day, from, to }];
  return [{ day: addDays(day, -1), from, to: 1440 }, ...(to > 0 ? [{ day, from: 0, to }] : [])];
}

async function read(call: Call, stretch: Part[]): Promise<{ devices: Device[]; odd: number }> {
  const devices = new Map<string, Device>();
  let odd = 0;
  for (const [i, part] of stretch.entries()) {
    // One after the other: a day can have 20 MB
    const found = readPulses(await call.get("beats", PATH, [["from", part.day], ["to", addDays(part.day, 1)], ["features", "samples"]]));
    odd += found.odd;
    const minuteAt = clockOf(part.day, call.zone);
    for (const p of found.items.filter((item) => item.day === part.day).flatMap((item) => item.devices)) {
      const device = devices.get(p.device) ?? { parts: stretch.map(() => new Map<number, Sum>()), given: 0 };
      devices.set(p.device, device);
      device.given += p.beats.length;
      add(p.beats, part, minuteAt, device.parts[i]!);
    }
  }
  return { devices: [...devices.values()].filter((d) => d.given), odd };
}

export async function beatsReport(call: Call, asked: { day: string | undefined; start: string | undefined; end: string | undefined }): Promise<string> {
  const { today } = call;
  if (asked.day && !isDay(asked.day)) throw new Tell(`“${asked.day}” isn't a day. Give it as YYYY-MM-DD, such as ${today}.`);
  // Before anything is asked
  partsOf(today, asked.start, asked.end);
  let days = asked.day ? [asked.day] : [];
  let odd = 0;
  if (!asked.day) {
    const found = await daysWith(call, addDays(today, 2 - LONGEST), addDays(today, 1));
    odd = found.odd;
    // The newest may be there without its beats yet, a little after midnight
    days = [...new Set(found.items)].toSorted().reverse().slice(0, 2);
    if (!days.length) return lines(noneFor("beat-to-beat intervals", odd, `in the last ${LONGEST - 1} days`), oddLine(odd));
  }
  let stretch: Part[] = [];
  let devices: Device[] = [];
  const empty: string[] = [];
  for (const day of days) {
    stretch = partsOf(day, asked.start, asked.end);
    const found = await read(call, stretch);
    odd += found.odd;
    devices = found.devices;
    if (devices.length) break;
    empty.push(day);
  }
  const clock = (m: number) => `${Math.floor(m / 60)}:${two(m % 60)}`;
  const [first, last] = [stretch[0]!, stretch.at(-1)!];
  const title = asked.start === undefined && asked.end === undefined ? longDay(last.day, today) : first === last ? `${longDay(first.day, today)} ${clock(first.from)}–${clock(first.to)}` : `${shortDay(first.day, today)} ${clock(first.from)} – ${shortDay(last.day, today)} ${clock(last.to)}`;
  if (!devices.length) {
    if (!asked.day) return lines(`Polar lists beat-to-beat intervals for ${empty.map((day) => longDay(day, today)).join(" and ")}, but gave none${asked.start || asked.end ? " there" : ""}. They may come with the next sync.`, oddLine(odd));
    const period = { from: first.day, to: last.day, last: last.day };
    // These days have just been looked at, whatever the list says
    const newest = async (from: string, until: string) => ((found) => ({ ...found, items: found.items.filter((day) => day < first.day || day > last.day) }))(await daysWith(call, from, until));
    const why = await helpWithReason({ today, period, longest: LONGEST, what: "other day with beat-to-beat intervals", newest });
    return lines([noneFor("beat-to-beat intervals", odd, `for ${title}`), why, tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  const told = devices.map(({ parts }, i): string => {
    const name = `${title}${devices.length > 1 ? `, device ${i + 1}` : ""}`;
    const all = Sum.of(parts.flatMap((hours) => [...hours.values()]));
    const missing = all.beats ? stretch.filter((_, n) => !parts[n]!.size) : [];
    const only = missing.length ? ` It has no good beats from ${missing.map((p) => `${shortDay(p.day, today)} ${clock(p.from)}–${clock(p.to)}`).join(", ")}, so it's only about the rest.` : "";
    if (!all.enough) return `${name}: too few good beats to compute from (${number(all.beats)}).${only}`;
    const by = parts.flatMap((hours) => [...hours].filter(([, sum]) => sum.enough).map(([hour, sum]) => `${hour}–${hour + 1}: ${sum.rmssd} ms, ${sum.pulse}`));
    const unsure = all.unsure ? ` For ${number(all.unsure)} of these Polar doesn't say how wrong they may be, so bad ones can be among them.` : "";
    return `${name}: RMSSD ${all.rmssd} ms, average pulse ${all.pulse}, from ${number(all.beats)} good beats.${unsure}${only}${by.length > 1 ? `\nRMSSD and pulse by hour: ${by.join(" · ")}.` : ""}`;
  });
  return lines(
    ...told,
    empty.length > 0 && `Polar also lists ${longDay(empty[0]!, today)}, but without beats yet.`,
    `RMSSD, a measure of HRV, is computed here from beats that follow each other. Left out are those with movement, without skin contact, sent late, or with a possible error over ${MOST_ERROR} ms. Compare only stretches of the same kind, such as nights, and not with Nightly Recharge's HRV, which Polar computes in its own way.`,
    odd > 0 && oddLine(odd),
  );
}
