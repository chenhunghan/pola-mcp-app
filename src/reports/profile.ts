import { longDay } from "../days.js";
import type { Call } from "../polar/client.js";
import { type Account, readAccount, readCatalog, readProfiles, readSubscriptions, type SportProfile, type Subscription } from "../polar/read-more.js";
import { apart, fixed, lines, number, oddLine, parts, plain } from "../say.js";
import { Tell, Unexpected } from "../tell.js";
import { bodyOf } from "./diary.js";
import { Sports } from "./workouts.js";

const MOST = 5;
const MOST_NAMES = 40;

const first = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
function about(account: Account | undefined): string {
  if (!account) return "Polar gave nothing about the person.";
  const { background, typicalDay, units, week, power } = account.settings;
  const body = [bodyOf(account.body), power !== undefined && `maximum aerobic power ${number(power)} W`].filter(Boolean).join(", ");
  const settings = parts(typicalDay && `typical day ${plain(typicalDay.replace("TYPICAL_DAY_", ""))}`, background && `training background ${plain(background)}`, units && `${plain(units)} units`, week && `weeks begin on ${first(plain(week))}`);
  return lines(body ? `In the person's settings: ${body}.` : "Polar gave no body values.", settings && `${first(settings)}.`);
}
function subscribed(all: Subscription[], today: string): string {
  if (!all.length) return "No subscription at Polar.";
  return `Subscription: ${all.map((s) => [s.name ?? "without a name", s.status && plain(s.status), s.trial && "free trial", s.ends && `${s.ends < today ? "ended" : "until"} ${longDay(s.ends, today)}`].filter(Boolean).join(", ")).join("; ")}.`;
}

const zones = (all: [number, number][]): string => all.map(([low, high], i) => `${i + 1}: ${fixed(low, Number.isInteger(low) ? 0 : 1)}–${fixed(high, Number.isInteger(high) ? 0 : 1)}`).join(", ");
const SOURCES: Record<string, string> = { DEFAULT: "Polar's own limits", THRESHOLD: "from the thresholds", FREE: "set by the person" };
const beats = (p: SportProfile): string => (p.zones.length ? `heart rate zones ${zones(p.zones)}${p.source ? ` (${SOURCES[p.source] ?? plain(p.source)})` : ""}` : "heart rate zones not given");

function detailed(p: SportProfile, name: string): string {
  const limits = parts(p.aerobic !== undefined && `aerobic threshold ${number(p.aerobic)} bpm`, p.anaerobic !== undefined && `anaerobic threshold ${number(p.anaerobic)} bpm`, p.speed !== undefined && `maximum aerobic speed ${fixed(p.speed)} km/h`, p.power !== undefined && `maximum aerobic power ${number(p.power)} W`, p.threshold !== undefined && `functional threshold power ${number(p.threshold)} W`);
  const watches = p.watches.flatMap((w) => {
    const lap = w.lap && (w.lap === "OFF" ? "automatic laps off" : `automatic laps by ${plain(w.lap)}`);
    const said = parts(w.gps && `GPS ${plain(w.gps)}`, lap, w.pause && `automatic pause ${w.pause === "OFF" ? "off" : "on"}`);
    return said ? [`On ${w.name ?? "the watch"}: ${said}.`] : [];
  });
  return lines(`${name}: ${beats(p)}.`, limits && `${first(limits)}.`, ...p.others.map((o) => `${first(o.name)} zones, in a unit that Polar doesn't document: ${zones(o.zones)}.`), ...watches.slice(0, 3));
}

/** Without one, what's the same in all of them, and their names in the watch's order */
async function sportsOf(call: Call, wanted: string | undefined): Promise<string> {
  const { items, odd } = readProfiles(await call.get("sports", "/sports/profiles"));
  if (!items.length) return lines(odd ? "Polar gave no sport profiles that could be read." : "Polar has no sport profiles.", oddLine(odd));
  const names = await Sports.of(call);
  if (wanted) {
    const its = items.filter((p) => names.name(p.sport).toLowerCase().includes(wanted) || p.sport === wanted);
    if (!its.length) return lines(`None of the person's ${items.length} sport profiles is for that sport. There are: ${[...new Set(items.map((p) => names.name(p.sport)))].slice(0, MOST_NAMES).join(", ")}.`, names.note, oddLine(odd));
    return lines(...its.slice(0, MOST).map((p) => detailed(p, names.name(p.sport))), its.length > MOST && `Not shown: ${its.length - MOST} more that fit. Ask for a more exact name.`, names.note, oddLine(odd));
  }
  let order: string[] | undefined;
  let note: string | undefined;
  try {
    order = readCatalog(await call.get("sports", "/sports/profile-list-catalog"));
  } catch (err) {
    if (!(err instanceof Tell)) throw err;
    // docs: it doesn't exist
    if (!(err instanceof Unexpected && err.status === 404)) note = `Which of them are on the watch couldn't be loaded. ${err.message}`;
  }
  const on = (order ?? []).flatMap((uuid) => items.find((p) => p.uuid === uuid) ?? []);
  const others = items.filter((p) => !on.includes(p));
  const named = (all: SportProfile[]) => `${all.slice(0, MOST_NAMES).map((p) => names.name(p.sport)).join(", ")}${all.length > MOST_NAMES ? ` and ${all.length - MOST_NAMES} more` : ""}`;
  const same = new Set(items.map(beats));
  return lines(
    on.length > 0 && `Sports on the watch, in its order: ${named(on)}.`,
    others.length > 0 && `${on.length ? "Other sport profiles" : "Sport profiles"}: ${named(others)}.`,
    same.size === 1 ? `In ${items.length === 1 ? "it" : "all of them"}: ${[...same][0]}.` : `Heart rate zones differ by sport: ask with a sport. ${names.name((on[0] ?? items[0]!).sport)}: ${beats(on[0] ?? items[0]!)}.`,
    note,
    names.note,
    oddLine(odd),
  );
}

export async function profileReport(call: Call, sport: string | undefined): Promise<string> {
  if (sport) return sportsOf(call, sport.toLowerCase());
  const { got, failed } = await apart(
    async () => about(readAccount(await call.get("profile", "/user/account-data"))),
    () => sportsOf(call, undefined),
    async () => {
      const { items, odd } = readSubscriptions(await call.get("subscription", "/subscriptions"));
      return lines(items.length || !odd ? subscribed(items, call.today) : "Polar gave no subscriptions that could be read.", oddLine(odd));
    },
  );
  return lines(...got, ...failed.map((message) => `Couldn't be loaded: ${message}`));
}
