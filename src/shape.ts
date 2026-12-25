/**
 * What an answer looks like, without what it says. It's meant to be shown to
 * someone who helps with this program, so a health value, a name, a date or an
 * id must never come through, not even as the name of a field.
 */
import { isObject } from "./polar/read.js";

/** Words of the names of Polar's fields, from its public documentation, but none of those for who a person is. Any other is covered. */
const FIELDS = new Set(
  `1 2 3 65 above acceleration action actions active activities activity added aerobic age alarm alcor all altitude amplitude anaerobic analysis ans application approved archived arrival ascent asleep at auto
  autolap automatic available average avg background baseline battery benefit blood bpm breathing broadcasting button by cadence calculation calib calibration calorie calories capella carbo cardio
  catalog category celsius change changes class cm code color comment comments completed contact continuity continuous contraction cooldown count counter crash created criterion current cycle cycles cycling
  daily data date day days decline deep default delta demand depth deregistered descent description detection deviation device devices direction display displays distance done down downhill duration durations
  ecg editable efficiency elapsed end entitlements entries error estimate evaluation event events exercise exercises exit exits expires external factor fat fatigue favorite features feedback feeling firmware
  first fitness flight flow fork format free from functional general goal gps group groups guidance hardware has hashed heart height higher hill hills hour hr hrv hypnogram id identifier idx in inactivity
  incline increase index indicator info information infos initial instructions intensity interpretation interruptions interval is items jump jumps key kg kilo kmh language lap laps last latitude layout leg
  legacy length level light limit limits list lists load localization localized location lock logs long longitude low lower lt manufacturer max maximum mean measurement measurements message met metadata
  meters method mets millis milliseconds min minimum minutes mobile model modified month movement ms muscle mv n name names new next night nightly non normalized note number of offline offset offsets on
  optimizer or orientation original orthostatic os other out overall own oxygen page parameters parent pause peaks per perceived percent percentage performance period periods phase phases phone physical plan
  points pool pools power pp ppi preferences previous product profile profiles program pros protein pulse purchased quality ran rate rating recharge recommendation recording recovery ref reference refresh
  region registered registration relaxation relevant rem reminder remote repeat report reset resistance respiration resting result results rmssd roundabout rounds route routes rpe rr rri rt running sales
  sample samples score scrolling sd sec seconds secs segment sensitivity sensor separator serialization session sessions sets setting settings sex short shown sirius skin sleep sleeps snooze solidity soreness
  source span special speed split splits spo sport sports sprint stand standup start state states statistics status steady step steps stop store straight strength stress stride stroke strokes style styles sub
  subscription subscriptions sum supine supported swimming swolf swum tap target telemetry temperature test tests text threshold time times timestamp timezone tip token total touch training transit transition
  trial trigger turn type types typical u unapproved unit units unknown up uphill upper uptime user uuid uuids value values variability variant variation vectors version vibration view vitality vo voice
  volume wake walking warmup way week weekly weight workout year zone zones`.trim().split(/\s+/),
);
const safeName = (name: string): string => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name.replace(/[A-Z]?[a-z]+|[A-Z]+|\d+/g, (word) => (FIELDS.has(word.toLowerCase()) ? word : "?")) : "?");

/** A list's length says something about the person, so only about how long it is. */
export const about = (n: number): string => (n === 0 ? "none" : n === 1 ? "one" : n < 10 ? "a few" : n < 100 ? "tens" : "hundreds or more");

interface Shape {
  kinds: Set<string>;
  objects: number;
  fields: Map<string, { shape: Shape; times: number }>;
  lengths: number[];
  items: Shape | undefined;
}
const empty = (): Shape => ({ kinds: new Set(), objects: 0, fields: new Map(), lengths: [], items: undefined });

function kindOf(value: unknown): string {
  if (typeof value === "boolean") return "yes/no";
  if (typeof value === "number") return "number";
  if (typeof value !== "string") return "nothing";
  if (!value.trim()) return "empty text";
  // A code such as SLEEP_RATING_SLEPT_WELL is a health value too
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(value)) return "code";
  if (/^\d{4}-\d{2}-\d{2}[\dT:.Z+ -]*$/.test(value)) return `date "${value.replace(/\.\d+/, ".0").replace(/\d/g, "0")}"`;
  if (/^\d+(\.\d+)?s$/.test(value)) return "text: seconds";
  if (/^-?\d+(\.\d+)?$/.test(value)) return "text: number";
  return value.length > 100 ? "long text" : "text";
}

function add(shape: Shape, value: unknown): void {
  if (Array.isArray(value)) {
    shape.lengths.push(value.length);
    shape.items ??= empty();
    for (const item of value) add(shape.items, item);
  } else if (isObject(value)) {
    shape.objects++;
    for (const [own, field] of Object.entries(value)) {
      const name = safeName(own);
      const before = shape.fields.get(name) ?? { shape: empty(), times: 0 };
      before.times++;
      add(before.shape, field);
      shape.fields.set(name, before);
    }
  } else shape.kinds.add(kindOf(value));
}

function print(shape: Shape, indent: string, lines: string[]): string {
  const kinds = [...shape.kinds].sort();
  const parts = kinds.length > 10 ? [...kinds.slice(0, 10), "…"] : kinds;
  if (shape.lengths.length) {
    const inner = shape.items ?? empty();
    const [least, most] = [shape.lengths.reduce((a, b) => Math.min(a, b)), shape.lengths.reduce((a, b) => Math.max(a, b))].map(about);
    parts.push(`list of ${least === most ? most : `${least} to ${most}`}${inner.kinds.size || inner.objects || inner.lengths.length ? `: ${print(inner, indent, lines)}` : ""}`);
  }
  if (shape.objects) {
    parts.push("fields");
    for (const [name, { shape: field, times }] of shape.fields) {
      const at = lines.push("") - 1;
      lines[at] = `${indent}${name}${times === shape.objects ? "" : " (not always)"}: ${print(field, `${indent}  `, lines)}`;
    }
  }
  return parts.join(" or ") || "nothing";
}

/** Names of fields and kinds of values. */
export function shapeOf(value: unknown): string[] {
  const shape = empty();
  add(shape, value);
  const lines: string[] = [];
  const top = print(shape, "    ", lines);
  return [`  ${top}`, ...lines];
}
