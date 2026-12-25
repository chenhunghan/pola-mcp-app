/**
 * An imitation of Polar's sign-in and its v4 data, made from the public
 * documentation and what other projects saw live. Each rule says which: "docs",
 * "seen live" or "guess". Where the real behaviour isn't known, it does the less
 * helpful thing, and a switch gives the other.
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type Answer, NoAnswer, type Send, waitOf } from "../../src/polar/send.js";
import { type Data, dataOf, dayAt, plus, type Profile, SPORTS } from "./person.js";

export interface Heard {
  method: string;
  host: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string | string[] | undefined>;
  form: URLSearchParams;
}
export interface Reply {
  status?: number;
  body?: string;
  headers?: Record<string, string>;
}
/** `silence`: never answers. `slow`: begins an answer that never ends. `hang up`: the connection breaks off */
export type Fault = Reply | "silence" | "slow" | "hang up";

const HOUR = 3_600_000;
const json = (body: unknown, status = 200): Reply => ({ status, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
/** docs: { "errorMessage": … }. The text could say anything about somebody */
const refuse = (status: number): Reply => json({ errorMessage: "A text that says something about somebody" }, status);
export const WEB_PAGE: Reply = { status: 200, body: "<!doctype html><title>Maintenance</title>", headers: { "Content-Type": "text/html" } };

interface App {
  secret: string;
  addresses: string[];
  /** The kinds that the person ticked for it. Undefined: all */
  scopes?: string[] | undefined;
}
interface SignIn {
  client: string;
  scopes: string[];
  access: string;
  refresh: string;
  ends: number;
  /** Earlier access tokens end by the clock too */
  old: Map<string, number>;
}

export class FakePolar {
  heard: Heard[] = [];
  apps = new Map<string, App>();
  signIns: SignIn[] = [];
  profile: Profile;
  zone = "Europe/Helsinki";
  now = Date.now;
  private made: { profile: Profile; minute: number; data: Data } | undefined;
  /** Set to change what the person has */
  data: Data | undefined;

  // Switches for what isn't known
  /** guess: a new refresh token each time, and the old one dies at once. "same": it stays. "none": the answer has no refresh token */
  renewal: "new" | "same" | "none" = "new";
  /** The old one still works */
  oldWorks = false;
  /** The next renewal is done, and its answer lost */
  loseRenewal = false;
  /** docs: 43199. One project reports about an hour */
  expiresIn = 43_199;
  /** guess: a client that asks for more than it may gets the error `invalid_scope`, as v3 beside v4 did. "fewer": it gets what it may. "page": Polar only shows an error itself */
  beyond: "error" | "fewer" | "page" = "error";
  /** docs: the answer has "scope" */
  tellsScope = true;
  /** seen live: a bare list. docs: { sports: [] } */
  sportsBare = true;
  /** seen live: {}. The other: an empty list */
  emptyList = false;
  /** seen live for activity, unknown for the others: records of the end day come too */
  endDay = false;
  /** An answer in place of the usual one */
  instead: (heard: Heard) => Fault | undefined | Promise<Fault | undefined> = () => undefined;
  /** How much faster than real the limits on time are, for send() */
  haste = 2000;

  atOnce = 0;
  mostAtOnce = 0;
  private codes = new Map<string, { client: string; back: string; scopes: string[]; until: number; used?: SignIn | true }>();
  private server: Server | undefined;
  private holds: { path: RegExp; go: Promise<void> }[] = [];
  url = "";

  constructor(profile: Profile = "full") {
    this.profile = profile;
  }

  // What the person does at Polar

  /** Makes a client on Polar's page. */
  register(...addresses: string[]): { id: string; secret: string } {
    const [id, secret] = [randomUUID(), randomUUID()];
    this.apps.set(id, { secret, addresses });
    return { id, secret };
  }
  /** Says yes or no on Polar's page. Gives the address that the browser is sent to. */
  allowAt(address: string, { no = false, without = [] as string[], error = "" } = {}): string {
    const url = new URL(address);
    const ask = url.searchParams;
    const app = this.apps.get(ask.get("client_id") ?? "");
    const back = ask.get("redirect_uri") ?? "";
    if (`${url.origin}${url.pathname}` !== "https://auth.polar.com/oauth/authorize" || ask.get("response_type") !== "code" || !app) throw new Error("Polar's page shows an error");
    // docs: compared exactly
    if (!app.addresses.includes(back)) throw new Error(`Polar's page shows an error about the address ${back}`);
    const to = new URL(back);
    to.searchParams.set("state", ask.get("state") ?? "");
    const asked = (ask.get("scope") ?? "").split(" ");
    if (app.scopes && asked.some((s) => !app.scopes?.includes(s))) {
      if (this.beyond === "page") throw new Error("Polar's page shows an error");
      if (this.beyond === "error") error ||= "invalid_scope";
    }
    if (no || error) to.searchParams.set("error", error || "access_denied");
    else {
      const code = randomUUID();
      const scopes = asked.filter((s) => !without.includes(s) && (app.scopes?.includes(s) ?? true));
      this.codes.set(code, { client: ask.get("client_id")!, back, scopes, until: this.now() + 10 * 60_000 });
      to.searchParams.set("code", code);
    }
    return to.href;
  }

  // Looking at what happened

  asks = (path: RegExp, method?: string): Heard[] => this.heard.filter((h) => path.test(h.path) && (!method || h.method === method));
  /** Requests for data */
  get asked(): number {
    return this.asks(/^\/v4\//).length;
  }
  get renewals(): number {
    return this.heard.filter((h) => h.form.get("grant_type") === "refresh_token").length;
  }
  /** Holds the answers of a path until the returned function is called. */
  hold(path: RegExp): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    const hold = { path, go: promise };
    this.holds.push(hold);
    return () => {
      this.holds.splice(this.holds.indexOf(hold), 1);
      resolve();
    };
  }

  // Answering

  private person(): Data {
    if (this.data) return this.data;
    const minute = Math.floor(this.now() / 60_000);
    if (this.made?.minute !== minute || this.made.profile !== this.profile) this.made = { profile: this.profile, minute, data: dataOf(this.profile, this.now(), this.zone) };
    return this.made.data;
  }

  async answer(h: Heard): Promise<Fault> {
    this.heard.push(h);
    this.mostAtOnce = Math.max(this.mostAtOnce, ++this.atOnce);
    try {
      for (const hold of this.holds.filter((hold) => hold.path.test(h.path))) await hold.go;
      const instead = await this.instead(h);
      if (instead) return instead;
      // Let others come in between, as on a real network
      await new Promise((r) => setImmediate(r));
      if (h.host === "auth.polar.com" && h.path === "/oauth/token" && h.method === "POST") return this.token(h);
      if (h.host === "www.polaraccesslink.com" && h.path.startsWith("/v4/data/") && h.method === "GET") return this.read(h);
      return refuse(404);
    } finally {
      this.atOnce--;
    }
  }

  private token({ headers, form }: Heard): Fault {
    const [id = "", secret] = Buffer.from(String(headers["authorization"] ?? "").replace("Basic ", ""), "base64").toString().split(":");
    const app = this.apps.get(id);
    if (!app || app.secret !== secret) return json({ error: "invalid_client" }, 401);
    if (form.get("grant_type") === "authorization_code") {
      const code = this.codes.get(form.get("code") ?? "");
      // guess, as v3's docs say: a second use of a code ends all tokens
      if (code?.used) {
        this.signIns = this.signIns.filter((s) => s !== code.used);
        return json({ error: "invalid_grant" }, 400);
      }
      if (!code || code.client !== id || code.back !== form.get("redirect_uri") || code.until < this.now()) return json({ error: "invalid_grant" }, 400);
      const signIn: SignIn = { client: id, scopes: code.scopes, access: randomUUID(), refresh: randomUUID(), ends: this.now() + this.expiresIn * 1000, old: new Map() };
      code.used = signIn;
      this.signIns.push(signIn);
      return this.tokens(signIn, true);
    }
    const signIn = this.signIns.find((s) => s.client === id && s.refresh === form.get("refresh_token"));
    if (form.get("grant_type") !== "refresh_token" || !signIn) return json({ error: "invalid_grant" }, 400);
    signIn.old.set(signIn.access, signIn.ends);
    signIn.access = randomUUID();
    signIn.ends = this.now() + this.expiresIn * 1000;
    if (this.renewal === "new" && !(this.loseRenewal && this.oldWorks)) signIn.refresh = randomUUID();
    const lost = this.loseRenewal;
    this.loseRenewal = false;
    return lost ? "hang up" : this.tokens(signIn, this.renewal !== "none");
  }
  private tokens = (s: SignIn, refresh: boolean): Reply => json({ access_token: s.access, token_type: "bearer", ...(refresh && { refresh_token: s.refresh }), expires_in: this.expiresIn, ...(this.tellsScope && { scope: s.scopes.join(" ") }), jti: "x" });

  private read({ path, query, headers }: Heard): Fault {
    const token = String(headers["authorization"] ?? "").replace("Bearer ", "");
    const signIn = this.signIns.find((s) => (s.access === token ? s.ends : (s.old.get(token) ?? 0)) > this.now());
    if (!signIn) return refuse(401);
    const what = path.slice("/v4/data".length);
    const route = ROUTES[what.replace(/^(\/routes)\/.*/, "$1")];
    if (!route) return refuse(404);
    // docs: 403 "Forbidden"
    if (!signIn.scopes.includes(route.scope)) return refuse(403);
    const features = query.getAll("features");
    // docs: features are repeated. In one, with commas, none is known
    if (features.some((f) => !route.features?.includes(f))) return refuse(400);
    let days: Days | undefined;
    if (route.range) {
      const [from, to] = route.names ?? ["from", "to"];
      const [first, end] = [query.get(from) ?? "", query.get(to) ?? ""];
      // seen live: workouts need a date and time without a zone; the others a plain day
      const form = route.timed ? /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/ : /^\d{4}-\d\d-\d\d$/;
      if (!form.test(first) || !form.test(end)) return refuse(400);
      const span = (Date.parse(end.slice(0, 10)) - Date.parse(first.slice(0, 10))) / (24 * HOUR);
      // seen live: sleep refuses from = to. docs: one day with features, else the longest range
      if (span < (what === "/sleeps" ? 1 : 0) || span > (features.length && !route.whole ? 1 : route.range)) return refuse(400);
      days = { from: first.slice(0, 10), to: end.slice(0, 10), endToo: this.endDay };
    }
    const reply = route.give(this, this.person(), features, days!, what);
    return "status" in reply ? (reply as Reply) : json("list" in reply ? reply["list"] : reply);
  }
  /** docs: an empty list or a missing one. seen live: {} */
  empty = <T>(list: T[], whole: (list: T[]) => object): object => (list.length || this.emptyList ? whole(list) : {});

  // Reached in the test's own process, or as a server

  /** In place of the program's own sending, without a network */
  send: Send = async ({ method, url, headers, body, ms }): Promise<Answer> => {
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const reply = await this.answer({ method, host: url.host, path: url.pathname, query: url.searchParams, headers: lower, form: new URLSearchParams(body ?? "") });
    if (reply === "silence" || reply === "slow") await new Promise((r) => setTimeout(r, ms / this.haste));
    if (typeof reply === "string") throw new NoAnswer();
    return { status: reply.status ?? 200, wait: waitOf((name) => Object.entries(reply.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1]), body: reply.body ?? "" };
  };

  handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const url = new URL(req.url ?? "/", `https://${req.headers.host}`);
    const reply = await this.answer({ method: req.method ?? "", host: url.host, path: url.pathname, query: url.searchParams, headers: req.headers, form: new URLSearchParams(Buffer.concat(chunks).toString()) });
    if (reply === "silence") return;
    if (reply === "hang up") return void req.socket.destroy();
    if (reply === "slow") return void res.writeHead(200, { "Content-Type": "application/json" }).write('{"nightSleeps": [');
    res.writeHead(reply.status ?? 200, reply.headers).end(reply.body ?? "");
  };
  async start(): Promise<this> {
    this.server = createServer((req, res) => void this.handle(req, res).catch(() => res.destroy()));
    await new Promise<void>((done) => this.server!.listen(0, "127.0.0.1", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop(): void {
    this.server?.close();
    this.server?.closeAllConnections();
  }
}

interface Days {
  from: string;
  to: string;
  endToo: boolean;
}
interface Route {
  scope: string;
  /** The longest without features, in days */
  range?: number;
  /** Whether features are allowed for the whole range */
  whole?: boolean;
  timed?: boolean;
  names?: [string, string];
  features?: string[];
  give(fake: FakePolar, data: Data, features: string[], days: Days, what: string): Record<string, unknown>;
}
type Json = Record<string, any>;
const within = (list: Json[], dayOf: (item: Json) => string, { from, to, endToo }: Days): Json[] => list.filter((item) => dayOf(item) >= from && (endToo ? dayOf(item) <= to : dayOf(item) < to));
const without = (item: Json, fields: string[]): Json => Object.fromEntries(Object.entries(item).filter(([name]) => !fields.includes(name)));

/** docs, unless it says something else */
const EXERCISE = { laps: "laps", statistics: "statistics", zones: "zones", "pause-times": "pauseTimes", "strength-training-results": "strengthTrainingResults" } as const;
const SESSION = { "test-results": "testResults", "training-load-report": "trainingLoadReport", "hill-splits": "hillSplits", comments: "comments" } as const;
const DIARY: Record<string, string> = { note: "notes", feeling: "feeling", feedback: "feedback", perceivedRecovery: "perceived-recovery", weight: "weight", physicalInformation: "physical-information" };
const ROUTES: Record<string, Route> = {
  "/sleeps": {
    scope: "sleep:read",
    range: 30,
    features: ["sleep-result", "original-sleep-result", "sleep-evaluation", "sleep-score"],
    give: (fake, data, features, days) =>
      fake.empty(within(data.sleeps, (n) => n["sleepDate"], days), (list) => ({
        nightSleeps: list.map((n) => ({ sleepDate: n["sleepDate"], ...(features.includes("sleep-result") && { sleepResult: n["sleepResult"] }), ...(features.includes("original-sleep-result") && n["originalSleepResult"] && { originalSleepResult: n["originalSleepResult"] }), ...(features.includes("sleep-evaluation") && { sleepEvaluation: n["sleepEvaluation"] }), ...(features.includes("sleep-score") && { sleepScore: n["sleepScore"] }) })),
      })) as Json,
  },
  "/nightly-recharge-results": {
    scope: "nightly_recharge:read",
    range: 28,
    features: ["samples"],
    give: (fake, data, features, days) => fake.empty(within(data.recharges, (r) => r["sleepResultDate"], days), (list) => ({ nightlyRechargeResults: { nightlyRechargeResults: features.length ? list : list.map((r) => without(r, ["hrvSamples", "breathingRateSamples"])) } })) as Json,
  },
  "/training-sessions/list": {
    scope: "training_sessions:read",
    range: 90,
    timed: true,
    features: [...Object.keys(EXERCISE), ...Object.keys(SESSION), "samples", "physical-info", "routes"],
    give: (fake, data, features, days) =>
      fake.empty(within(data.workouts, (w) => String(w["startTime"]).slice(0, 10), days), (list) => ({
        trainingSessions: list.map((w) => ({
          ...without(w, Object.entries(SESSION).flatMap(([feature, field]) => (features.includes(feature) ? [] : [field]))),
          exercises: (w["exercises"] ?? []).map((e: Json) => without(e, Object.entries(EXERCISE).flatMap(([feature, field]) => (features.includes(feature) ? [] : [field])))),
        })),
      })) as Json,
  },
  "/activity/list": {
    scope: "activity:read",
    range: 90,
    features: ["samples", "activity-target", "physical-information"],
    // seen live: the end day comes too
    give: (fake, data, features, days) => fake.empty(within(data.activity, (a) => a["date"], { ...days, endToo: true }), (list) => ({ activities: { activityDays: list.map((a) => (features.includes("samples") ? a : { date: a["date"] })) } })) as Json,
  },
  "/continuous-samples": {
    scope: "continuous_samples:read",
    range: 30,
    whole: true,
    features: ["heart-rate-samples"],
    give: (fake, data, features, days) => fake.empty(features.length ? within(data.heart, (h) => h["date"], days) : [], (list) => ({ continuousSamples: { heartRateSamplesPerDay: list } })) as Json,
  },
  "/tests/list": {
    scope: "tests:read",
    range: 90,
    features: ["samples"],
    give: (fake, data, _, days) => fake.empty(within(data.tests, (t) => String(t["startTime"]).slice(0, 10), days), (list) => ({ data: { tests: list } })) as Json,
  },
  "/temperature-measurements": {
    scope: "temperature_measurement:read",
    range: 90,
    give: (fake, data, _, days) => fake.empty(within(data.temperatures, (t) => String(t["startTime"]).slice(0, 10), days), (list) => ({ temperatureMeasurementPeriod: list })) as Json,
  },
  "/training-target/calendar-targets": {
    scope: "training_targets:read",
    range: 366,
    // seen live. docs: fromDate, toDate
    names: ["from", "to"],
    give: (fake, data, _, days) => fake.empty(within(data.targets, ({ session: { startTime: s } }) => `${s.year}-${String(s.month).padStart(2, "0")}-${String(s.day).padStart(2, "0")}`, days), (list) => ({ trainingTarget: list })) as Json,
  },
  "/calendar/list": {
    scope: "calendar:read",
    range: 90,
    whole: true,
    // seen live, as for workouts. docs: a day
    timed: true,
    features: Object.values(DIARY),
    give: (fake, data, features, days) =>
      fake.empty(within(data.diary, (e) => String(Object.values<Json>(e)[0]?.["dateTime"]).slice(0, 10), days).filter((e) => features.includes(DIARY[Object.keys(e)[0]!] ?? "")), (list) => ({ data: { entries: list } })) as Json,
  },
  "/training-target/favorites": { scope: "training_targets:read", give: (fake, data) => fake.empty(data.saved, (list) => ({ favoriteTarget: list })) as Json },
  "/ppi-samples": {
    scope: "ppi_data:read",
    range: 90,
    features: ["samples"],
    give: (fake, data, features, days) => fake.empty(within(data.beats, (b) => b["date"], days), (list) => ({ dailyPpiSamples: list.map((b) => (features.length ? b : without(b, ["ppiSamplesPerDevice"]))) })) as Json,
  },
  "/skin-contacts": {
    scope: "skin_contact:read",
    range: 90,
    give: (fake, data, _, days) => fake.empty(within(data.contacts, (c) => String(c["startTime"]).slice(0, 10), days), (list) => ({ skinContactPeriods: list })) as Json,
  },
  "/sleep-wake-vectors": {
    scope: "sleep:read",
    range: 7,
    give: (fake, data, _, days) => fake.empty(within(data.wakes, (w) => w["date"], days), (list) => ({ sleepWakeVectors: list })) as Json,
  },
  "/user/account-data": { scope: "profile:read", give: (_, data) => ({ accountData: data.account }) },
  "/sports/profiles": { scope: "sports:read", give: (fake, data) => fake.empty(data.profiles, (list) => ({ profiles: list })) as Json },
  // docs: 404 when there's none
  "/sports/profile-list-catalog": { scope: "sports:read", give: (_, data) => (data.catalog ? { catalog: data.catalog } : { ...refuse(404) }) },
  "/subscriptions": { scope: "user_subscription:read", give: (fake, data) => fake.empty(data.subscriptions, (list) => ({ userSubscriptions: { userSubscriptions: list } })) as Json },
  // guess: the token is there and empty when there's no other page
  "/error-logs": { scope: "telemetry:read", give: (_, data) => ({ errorLogs: data.faults, nextPageToken: "" }) },
  "/telemetry-logs": { scope: "telemetry:read", give: (_, data) => ({ telemetryLogs: data.events, nextPageToken: "" }) },
  "/mobile-telemetry-entries": { scope: "telemetry:read", give: (_, data) => ({ ...(data.syncs && { groups: data.syncs }), nextPageToken: "" }) },
  "/routes": {
    scope: "routes:read",
    give(_, data, __, ___, what) {
      const userRoute = data.routes[what.slice("/routes/".length)];
      return userRoute ? { userRoute } : { ...refuse(404) };
    },
  },
  "/sports/list": {
    scope: "sports:read",
    give(fake) {
      const list = SPORTS.map(([id, name, en]) => ({ id: { id: Number(id) }, name, ...(en && { localizedNames: { en, fi: `${en} (fi)` } }) }));
      return fake.sportsBare ? { list } : { sports: list };
    },
  },
  "/user-devices": {
    scope: "devices:read",
    give: (_, data) => (data.devices ? { devicesData: data.devices, userDevicesData: { activeDevices: [{ deviceReference: { uuid: "u-1" } }], archivedDevices: [{ deviceReference: { uuid: "u-2" } }] } } : { ...refuse(500) }),
  },
};

export { dayAt, plus };
