import { addDays, longDay, shortDay, weekday } from "../days.js";
import { type Call, NotAllowed } from "../polar/client.js";
import { eachDay, failedLine, lines, number, oddLine, sumOf } from "../say.js";
import { Tell } from "../tell.js";
import { activityOf, soFar } from "./activity.js";
import { hrv, level, LONGEST as RECHARGE_DAYS, recharges } from "./recharge.js";
import { averages, isEvening, LONGEST as SLEEP_DAYS, nightHint, nightsOf, noRecord, sleepDays, sleptLines } from "./sleep.js";
import { bySport, Sports, totals, workouts } from "./workouts.js";

// In one request each, with tomorrow: a traveller's watch can be a day ahead

/** Lines about one kind of data. `none`: Polar has nothing, for a reason that nobody knows */
type Told = { lines: string[]; none?: true };

const nothing = (what: string, when: string, odd: number): Told => (odd ? { lines: [`${what}: nothing that could be read ${when}.`, oddLine(odd) ?? ""] } : { lines: [`${what}: none ${when}.`], none: true });

async function sleep(call: Call, days: number, active: ReturnType<typeof activityOf>): Promise<Told> {
  const { today } = call;
  const { items: all, odd } = await sleepDays(call, addDays(today, 2 - SLEEP_DAYS), addDays(today, 1));
  const [newest] = all;
  if (!newest) {
    const none = nothing("Sleep", `in the last ${SLEEP_DAYS - 1} days`, odd);
    return { ...none, lines: [...none.lines, (await nightHint(call, today, odd, active)) ?? ""] };
  }
  const wanted = all.filter((day) => day > addDays(today, -days));
  // Without one in these days, the newest there is. One for tomorrow can be a sleep of this evening
  const before = all.find((day) => day <= today);
  const tried = await eachDay(before && !wanted.includes(before) ? [...wanted, before] : wanted, (day) => nightsOf(call, day));
  const nights = tried.flatMap((t) => ("got" in t ? [{ day: t.day, ...t.got }] : []));
  const told = (some: typeof nights) => some.flatMap((n) => sleptLines(days === 1 && n.day === today ? "Sleep" : `Night to ${shortDay(n.day, today)}`, n, today, odd));
  // Or the night of a watch that's a day ahead
  const late = !all.includes(today) && !nights.some((n) => n.day > today && n.night) && `Sleep: ${noRecord(`the night to ${shortDay(today, today)}`, today, today, odd)}${before ? `, the newest before it is for ${shortDay(before, today)}` : ""}.`;
  const allOdd = nights.reduce((sum, n) => sum + n.odd, odd);
  const hint = !nights.some((n) => n.day >= today && n.night) && !tried.some((t) => "failed" in t && t.day >= today) && (await nightHint(call, today, allOdd, active));
  const known = nights.flatMap(({ day, night }) => (wanted.includes(day) && night) || []);
  // Also a day with only a sleep outside the night
  const missing = days - wanted.filter((day) => day <= today).length + nights.filter((n) => wanted.includes(n.day) && n.day <= today && !n.night && n.others.length).length;
  return { lines: [late, ...told(nights.filter((n) => n.day >= today && !isEvening(n, today))), hint, ...told(nights.filter((n) => isEvening(n, today))), ...told(nights.filter((n) => n.day < today)), days > 1 && known.length > 1 && averages(known), days > 1 && missing > 0 && !allOdd && `Nights without a record: ${missing} of ${days}.`, failedLine(tried, today), oddLine(allOdd)].filter((l) => l !== undefined && l !== false) };
}

async function recharge(call: Call, days: number): Promise<Told> {
  const { today } = call;
  const { items, odd } = await recharges(call, addDays(today, 2 - RECHARGE_DAYS), addDays(today, 1));
  const [newest] = items;
  if (!newest) return nothing("Nightly Recharge", `in the last ${RECHARGE_DAYS - 1} days`, odd);
  const wanted = items.filter((r) => r.day > addDays(today, -days));
  if (days > 1 && wanted.length) return { lines: [`Nightly Recharge: ${wanted.map((r) => `${shortDay(r.day, today)} ${[level(r), hrv(r)].filter(Boolean).join(", ")}`).join("; ")}.`, oddLine(odd) ?? ""] };
  return { lines: [`Nightly Recharge${newest.day < today ? ` for ${shortDay(newest.day, today)}, the newest${odd ? " that could be read" : ""}` : ""}: ${[`${level(newest)}.`, hrv(newest) && `${hrv(newest)}.`].filter(Boolean).join(" ")}`, oddLine(odd) ?? ""] };
}

async function training(call: Call, days: number): Promise<Told> {
  const { today } = call;
  const { items, odd } = await workouts(call, addDays(today, -27), addDays(today, 1));
  if (!items.length) return nothing("Workouts", "in the last 28 days", odd);
  const recent = items.filter((w) => w.day > addDays(today, -7));
  const before = items.filter((w) => w.day <= addDays(today, -7));
  const { sum, without } = sumOf(before.map((w) => w.load));
  const earlier = !before.length ? "none" : sum === undefined ? "training load not known" : `training load ${number(sum / 3)} a week${without ? ` (${without} of ${before.length} without a value)` : ""}`;
  const sports = days > 1 && recent.length ? await Sports.of(call) : undefined;
  return { lines: [`Workouts, last 7 days: ${recent.length ? `${recent.length}, ${totals(recent, { metres: days > 1 })}` : "none"}. The three weeks before: ${earlier}.`, sports ? `Sports: ${bySport(recent, sports)}.` : "", sports?.note ?? "", oddLine(odd) ?? ""] };
}

async function activity(call: Call, active: ReturnType<typeof activityOf>): Promise<Told> {
  const { today } = call;
  const tried = await eachDay([today, addDays(today, -1)], (day) => (day === today ? active : activityOf(call, day)));
  let odd = 0;
  const told = tried.flatMap((t) => {
    if (!("got" in t)) return [];
    odd += t.got.odd;
    const devices = (t.got.active?.devices ?? []).filter((d) => d.steps !== undefined);
    const which = t.day === today ? "today" : "yesterday";
    if (!devices.length) return [`${t.got.odd ? "nothing that could be read" : "none"} for ${which}`];
    const until = devices.length === 1 && devices[0] && soFar(devices[0], t.day, call);
    const counts = devices.map((d) => number(d.steps ?? 0)).join(" and ");
    return [`${counts}${t.day === today ? " so far today" : " yesterday"}${until ? ` until ${until}` : ""}${devices.length > 1 ? ` (${devices.length} devices, maybe the same steps)` : ""}`];
  });
  const none = told.some((line) => line.startsWith("none"));
  return { lines: [`Steps: ${told.join(", ")}.`, failedLine(tried, today) ?? "", oddLine(odd) ?? ""], ...(none && { none }) };
}

export async function overviewReport(call: Call, days: number): Promise<string> {
  const { today } = call;
  // Asked once, for the steps and for a night that's missing. Both see by themselves when it fails
  const active = activityOf(call, today);
  active.catch(() => undefined);
  const kinds = [["Sleep", () => sleep(call, days, active)], ["Nightly Recharge", () => recharge(call, days)], ["Workouts", () => training(call, days)], ["Steps", () => activity(call, active)]] as const;
  const tried = await Promise.all(
    kinds.map(async ([name, of]): Promise<{ name: string; told?: Told; failed?: Tell }> => {
      try {
        return { name, told: await of() };
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        return { name, failed: err };
      }
    }),
  );
  const failed = tried.flatMap((t) => (t.failed ? [{ name: t.name, err: t.failed }] : []));
  const why = new Set(failed.map((f) => f.err.message));
  if (failed.length === tried.length && why.size === 1) throw failed[0]!.err;
  const refused = failed.filter((f) => f.err instanceof NotAllowed).map((f) => f.name);
  const others = [...new Set(failed.filter((f) => !(f.err instanceof NotAllowed)).map((f) => f.err.message))];
  return lines(
    `${weekday(today)} ${longDay(today, today)} ${today.slice(0, 4)}`,
    ...tried.flatMap((t) => t.told?.lines ?? []),
    tried.some((t) => t.told?.none) && "Where there's none, either the watch wasn't worn or synced, or it doesn't measure it. Polar doesn't say which.",
    refused.length > 0 && `Not allowed at Polar: ${refused.join(", ")}. The person can connect again to allow it.`,
    ...others.map((message) => `Couldn't be loaded: ${failed.filter((f) => f.err.message === message).map((f) => f.name).join(", ")}. ${message}`),
  );
}
