import { longDay, longSpan, type Period } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Plan, readPlans } from "../polar/read.js";
import { count, distance, inPieces, length, lines, noneFor, oddLine, parts } from "../say.js";
import { Sports } from "./workouts.js";

const MOST_PHASES = 12;

function told(p: Plan, sports: Sports, today: string): string {
  const what = parts(p.sport !== undefined && sports.name(p.sport), p.length !== undefined && length(p.length), p.metres !== undefined && distance(p.metres));
  const phases = p.phases.length > 1 ? ` Phases: ${p.phases.slice(0, MOST_PHASES).join(", ")}${p.phases.length > MOST_PHASES ? `, and ${p.phases.length - MOST_PHASES} more` : ""}.` : "";
  return `${longDay(p.day, today)}${p.clock ? ` ${p.clock}` : ""} ${[p.name, what].filter(Boolean).join(", ") || "a workout"}.${p.done === undefined ? "" : p.done ? " Done." : " Not done."}${phases}${p.about ? ` ${p.about}` : ""}`;
}

/** The soonest first */
export async function planReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const found = await inPieces(period.from, period.last, 31, async (w) => readPlans(await call.get("plan", "/training-target/calendar-targets", [["from", w.from], ["to", w.to]])), (p) => p.day);
  const odd = oddLine(found.odd);
  const at = (p: Plan) => `${p.day} ${(p.clock ?? "").padStart(5, "0")}`;
  const items = found.items.toSorted((a, b) => (at(a) < at(b) ? -1 : 1));
  if (!items.length) return lines(noneFor("planned workouts", found.odd, `for ${longSpan(period, today)}`, "plan"), odd);
  const sports = await Sports.of(call);
  return lines(`${count(items.length, "planned workout")}, ${longSpan(period, today)}:`, ...items.map((p) => told(p, sports, today)), sports.note, odd);
}
