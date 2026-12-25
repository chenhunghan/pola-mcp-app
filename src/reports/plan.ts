import { longDay, longSpan, type Period } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Goal, type Plan, readPlans, readSaved } from "../polar/read.js";
import { readRoute } from "../polar/read-more.js";
import { count, distance, inPieces, length, lines, noneFor, number, oddLine, parts } from "../say.js";
import { Tell, Unexpected } from "../tell.js";
import { Sports } from "./workouts.js";

const MOST_PHASES = 12;
/** Each takes a request, and its answer can be long */
const MOST_ROUTES = 8;
const MOST_SAVED = 40;

/** What's said of each route, by its id */
interface Routes {
  told: Map<string, string>;
  notes: string[];
}
/** The answer is right without them too, so what fails is only told. Neither its name nor where it goes is: only its size. Several are told apart by a number */
async function routesOf(call: Call, goals: Goal[]): Promise<Routes> {
  const all = [...new Set(goals.flatMap((g) => g.routes))];
  const failed = new Set<string>();
  const told = await Promise.all(
    all.slice(0, MOST_ROUTES).map(async (id, i): Promise<[string, string]> => {
      try {
        const route = readRoute(await call.get("routes", `/routes/${id}`));
        if (!route) return [id, "a route that Polar gave nothing about"];
        const size = parts(route.metres !== undefined && distance(route.metres), route.climb !== undefined && `climb about ${number(route.climb)} m`, route.highest !== undefined && `highest point ${number(route.highest)} m`, route.turns && "with turn-by-turn guidance");
        return [id, `${all.length > 1 ? `route ${i + 1}` : "a route"}${size ? `: ${size}` : ""}`];
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        // docs: also for a route from Komoot, Strava and others
        if (err instanceof Unexpected && err.status === 404) return [id, "a route that Polar doesn't give, perhaps because it's from another service"];
        failed.add(err.message);
        return [id, "a route"];
      }
    }),
  );
  const more = all.length - MOST_ROUTES;
  return {
    told: new Map(told),
    notes: [...(told.some(([, text]) => text.includes("climb about")) ? ["Climbs are computed from the heights of the route's points."] : []), ...(more > 0 ? [`${count(more, "more route")} not looked up.`] : []), ...[...failed].map((message) => `Not all routes could be loaded. ${message}`)],
  };
}
function goal(g: Goal, sports: Sports, routes: Routes): { title: string; more: string } {
  const what = parts(g.sport !== undefined && sports.name(g.sport), g.length !== undefined && length(g.length), g.metres !== undefined && distance(g.metres), g.kcal !== undefined && `${number(g.kcal)} kcal`);
  const phases = g.phases.length > 1 ? ` Phases: ${g.phases.slice(0, MOST_PHASES).join(", ")}${g.phases.length > MOST_PHASES ? `, and ${g.phases.length - MOST_PHASES} more` : ""}.` : "";
  const way = g.routes.map((id) => ` Follows ${routes.told.get(id) ?? "a route"}.`).join("");
  return { title: [g.name, what].filter(Boolean).join(", ") || "a workout", more: `${phases}${way}${g.about ? ` ${g.about}` : ""}` };
}
function told(p: Plan, sports: Sports, routes: Routes, today: string): string {
  const { title, more } = goal(p, sports, routes);
  return `${longDay(p.day, today)}${p.clock ? ` ${p.clock}` : ""} ${title}.${p.done === undefined ? "" : p.done ? " Done." : " Not done."}${more}`;
}

/** The soonest first */
export async function planReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const found = await inPieces(period.from, period.last, 31, async (w) => readPlans(await call.get("plan", "/training-target/calendar-targets", [["from", w.from], ["to", w.to]])), (p) => p.day);
  const odd = oddLine(found.odd);
  const at = (p: Plan) => `${p.day} ${(p.clock ?? "").padStart(5, "0")}`;
  const items = found.items.toSorted((a, b) => (at(a) < at(b) ? -1 : 1));
  if (!items.length) return lines(noneFor("planned workouts", found.odd, `for ${longSpan(period, today)}`, "plan"), odd);
  const [sports, routes] = await Promise.all([Sports.of(call), routesOf(call, items)]);
  return lines(`${count(items.length, "planned workout")}, ${longSpan(period, today)}:`, ...items.map((p) => told(p, sports, routes, today)), ...routes.notes, sports.note, odd);
}

/** What the person keeps in Flow to use again, on no day */
export async function savedReport(call: Call): Promise<string> {
  const { items, odd } = readSaved(await call.get("plan", "/training-target/favorites"));
  if (!items.length) return lines(odd ? "Polar gave no saved workouts that could be read." : "The person has no saved workouts in Polar Flow's favourites.", oddLine(odd));
  const shown = items.slice(0, MOST_SAVED);
  const [sports, routes] = await Promise.all([Sports.of(call), routesOf(call, shown)]);
  return lines(
    `${count(items.length, "saved workout")} in Polar Flow's favourites:`,
    ...shown.map((g) => {
      const { title, more } = goal(g, sports, routes);
      return `${title}.${more}`;
    }),
    items.length > MOST_SAVED && `Not shown: ${items.length - MOST_SAVED} more.`,
    ...routes.notes,
    sports.note,
    oddLine(odd),
  );
}
