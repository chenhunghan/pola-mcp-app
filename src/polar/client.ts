/**
 * Everything this program asks of Polar for an answer. It only reads. The sign-in
 * is renewed here, before a question that needs it and never in the background.
 */
import { localOf } from "../days.js";
import type { Place } from "../place.js";
import type { SignIn, Store } from "../store.js";
import { Failed, Tell, Unexpected } from "../tell.js";
import { NoTokens, renew, type Tokens } from "./auth.js";
import { ADMIN, DATA, type Kind, NAMES, stateOf, USER_AGENT } from "./names.js";
import { type Answer, DATA_MS, LARGE_BYTES, NoAnswer } from "./send.js";

const MINUTE = 60_000;
/** Cloudflare's free plan allows 50 in one run */
const MOST_REQUESTS = 40;
const MOST_AT_ONCE = 4;
/** Reading may be tried once more, but not so often that a question about many days needs twice as many */
const MOST_AGAIN = 3;
/** After so many without an answer, the rest of the question isn't asked */
const MOST_SILENT = 3;
/** After a renewal whose outcome isn't known */
const AGAIN_MS = 5 * MINUTE;
/** docs: the limit is for 15 minutes */
const PAUSE_MS = 15 * MINUTE;

export const HOW = "watch_connection gives the page where the person can do that.";
const SILENT = "Polar didn't answer. Try again in a few minutes. This doesn't mean that there's no data.";

/** The person left it out at Polar, or it wasn't asked for when they connected. `basics`: they went on with less, since their key didn't allow it */
export class NotAllowed extends Tell {
  constructor(kind: Kind, asked: boolean, basics: boolean) {
    const add = basics ? `it has to be allowed for their key at ${ADMIN} first, and then they connect again` : "the person connects again";
    super(asked ? `The person hasn't allowed ${NAMES[kind]} at Polar. They can connect again to allow it: ${HOW}` : `The connection to Polar was made without ${NAMES[kind]}, so it can't be read yet. Everything else goes on working. To add it, ${add}: ${HOW}`);
  }
}

/** When something may be asked again: "14:20", with the day when that isn't today */
export function sayTime(at: number, now: number, zone: string): string {
  const [then, today] = [localOf(at, zone), localOf(now, zone)];
  return then.day === today.day ? then.clock : `${then.clock} on ${then.day}`;
}

/** How long Polar wants to be left alone: seconds or a date, when it says so. A day at most */
export function pauseMs(wait: string | undefined, now: number): number {
  const seconds = wait?.trim() ? Number(wait) : NaN;
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(wait ?? "") - now;
  return ms > 0 ? Math.min(ms, 1440 * MINUTE) : PAUSE_MS;
}

export class Polar {
  /** What couldn't be saved. The old one may be worth nothing by now, so this is the only one there is */
  private unsaved: { old: string; n: string; tokens: Tokens } | undefined;
  private renewing: Promise<unknown> | undefined;
  private running = 0;
  private waiting: (() => void)[] = [];

  constructor(
    readonly store: Store,
    readonly place: Place,
  ) {}

  get zone(): string {
    return this.store.get("zone") ?? "UTC";
  }
  get today(): string {
    return localOf(this.store.now(), this.zone).day;
  }

  /** For one question of an assistant */
  begin(): Call {
    const signIn = this.store.get("signIn");
    if (!signIn) throw this.nobody();
    this.checkPause();
    return new Call(this, signIn);
  }
  private nobody(): Tell {
    return new Tell(this.store.get("ended") ? `Polar has ended the sign-in. The person has to connect again: ${HOW}` : `Polar isn't connected ${this.place.here}. ${HOW}`);
  }
  checkPause(): void {
    const until = this.store.pausedUntil;
    if (until) throw new Tell(`Polar asks to wait until ${sayTime(until, this.store.now(), this.zone)}. Asking before that doesn't help.`);
  }
  pause(wait: string | undefined): void {
    this.store.pause(this.store.now() + pauseMs(wait, this.store.now()));
  }

  /** Until nothing is on its way that would be lost */
  async idle(): Promise<void> {
    await this.renewing;
    await this.keep();
  }

  /** At most a few requests at once, whoever asks */
  async turn<T>(run: () => Promise<T>): Promise<T> {
    if (this.running >= MOST_AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    else this.running++;
    try {
      return await run();
    } finally {
      const next = this.waiting.shift();
      // The turn is handed on, so nobody else can take it in between
      if (next) next();
      else this.running--;
    }
  }

  /** The current sign-in, or why there's none. `n`: the one that the question began with: another one may be another account's */
  current(n: string): SignIn {
    const signIn = this.store.get("signIn");
    if (!signIn && this.store.get("ended")) throw this.nobody();
    if (signIn?.n !== n) throw new Tell("The connection to Polar was ended or changed in the meantime. Ask again.");
    return signIn;
  }

  /** An access token that works. `count`: hears of a request that this takes */
  async access(n: string, count: () => void): Promise<string> {
    return this.ready(n, false) ?? this.place.alone(async () => this.ready(n) ?? this.renew(this.current(n), count));
  }

  /** One that needn't be renewed now. Whoever waited for somebody else's renewal finds the new one here. `alone`: nobody is renewing it at this moment, so what's noted about the last try is how that ended */
  private ready(n: string, alone = true): string | undefined {
    if (this.unsaved && !this.save()) return this.unsaved.n === n ? this.unsaved.tokens.access : undefined;
    const s = this.current(n);
    const now = this.store.now();
    if (now < s.early) return s.access;
    const wait = s.tried !== undefined && now < s.tried + AGAIN_MS;
    if (now < s.ends && (wait || s.refused)) return s.access;
    if (!alone) return undefined;
    if (s.refused) throw new Tell(`Polar doesn't accept the person's client secret any more. They have to enter it again: ${HOW}`);
    if (wait) throw new Tell(`Polar didn't answer when the sign-in was renewed, so it isn't known whether that worked. Try again at ${sayTime((s.tried ?? now) + AGAIN_MS + MINUTE, now, this.zone)}.`);
    return undefined;
  }

  /** Only one at a time gets here, on a computer also of all processes (`alone`). */
  private async renew(s: SignIn, count: () => void): Promise<string> {
    this.checkPause();
    const now = this.store.now();
    count();
    this.store.trying(s.refresh);
    const work = renew(this.place.send, s.client, s.refresh, this.store.now);
    this.renewing = work.catch(() => undefined);
    let tokens: Tokens;
    try {
      tokens = await work;
    } catch (err) {
      if (!(err instanceof NoTokens)) throw err;
      if (err.why === "grant") {
        this.store.end(s.refresh);
        this.current(s.n);
      }
      if (err.why === "client" || err.why === "busy") this.store.answered(s.refresh, err.why === "client");
      if (err.why === "busy") this.pause(err.wait);
      if (now < s.ends) return s.access;
      if (err.why === "busy") this.checkPause();
      const again = this.ready(s.n);
      if (again) return again;
      throw err;
    } finally {
      this.renewing = undefined;
    }
    this.unsaved = { old: s.refresh, n: s.n, tokens };
    if (await this.keep()) this.current(s.n);
    return tokens.access;
  }

  /** Tries a few times: the storage may only be busy, and the old pair may be worth nothing by now. */
  private async keep(): Promise<boolean> {
    for (let tries = 1; !this.save(); tries++) {
      if (tries === 3) return false;
      await new Promise((again) => setTimeout(again, 100));
    }
    return true;
  }
  /** False while it can't be: then it's tried again before anything else. */
  private save(): boolean {
    if (!this.unsaved) return true;
    try {
      this.store.renewed(this.unsaved.old, this.unsaved.tokens);
    } catch {
      // The storage is full or locked. What's in memory works meanwhile
      return false;
    }
    this.unsaved = undefined;
    return true;
  }
}

/** All requests for one question */
export class Call {
  private asked = 0;
  private again = 0;
  private silent = 0;

  constructor(
    private polar: Polar,
    private signIn: SignIn,
  ) {}

  get store(): Store {
    return this.polar.store;
  }
  get zone(): string {
    return this.polar.zone;
  }
  get now(): number {
    return this.polar.store.now();
  }
  get today(): string {
    return this.polar.today;
  }

  private count = (): void => {
    if (this.asked >= MOST_REQUESTS) throw new Tell("That takes too many requests at once. Ask for fewer days.");
    this.asked++;
  };

  /** What Polar gives for a kind of data: an object or a list, not looked at further. */
  get(kind: Kind, path: string, query: string[][] = []): Promise<unknown> {
    const state = stateOf(this.signIn, kind);
    if (state !== "allowed") return Promise.reject(new NotAllowed(kind, state === "refused", this.signIn.asked !== undefined));
    return this.polar.turn(() => this.ask(kind, path, query));
  }

  /**
   * The same with details that nobody has seen on the real service (`more`).
   * When that fails, whatever the reason, it's asked once more without them, and
   * the answer has to say so: what worked before goes on working. Not after a
   * pause or a trouble with the sign-in: those are about every request.
   */
  async getMore(kind: Kind, path: string, query: string[][], more: string[]): Promise<{ body: unknown; without: string | undefined }> {
    try {
      return { body: await this.get(kind, path, [...query, ...more.map((name) => ["features", name])]), without: undefined };
    } catch (err) {
      if (!(err instanceof Failed)) throw err;
      return { body: await this.get(kind, path, query), without: "Some details are missing: asked for them, Polar gave no answer that could be used." };
    }
  }

  private async ask(kind: Kind, path: string, query: string[][]): Promise<unknown> {
    const access = await this.polar.access(this.signIn.n, this.count);
    let answer = await this.send(path, query, access);
    if (answer.status === 401) {
      // Just renewed, and refused all the same: renewing again would only repeat it
      const s = this.polar.current(this.signIn.n);
      if (s.access === access && this.now - s.renewedAt < AGAIN_MS) throw refusedAgain();
      this.store.spent(access);
      answer = await this.send(path, query, await this.polar.access(this.signIn.n, this.count));
      if (answer.status === 401) throw refusedAgain();
    }
    // What came is another account's when the person has changed it meanwhile
    this.polar.current(this.signIn.n);
    const { status, wait, body } = answer;
    if (status === 429) {
      this.polar.pause(wait);
      this.polar.checkPause();
    }
    if (status === 403) throw new Failed(`Polar refused to give ${NAMES[kind]}. Perhaps the person or their key doesn't allow it. They can check the key at ${ADMIN}, and connect again: ${HOW}`);
    if (status >= 500) throw new Failed(`Polar has a problem with ${NAMES[kind]} (status ${status}). Try again later. This doesn't mean that there's no data.`);
    // guess: v4's docs have only 200
    if (status === 204) return {};
    if (status !== 200) throw new Unexpected(`status ${status} for ${NAMES[kind]}`, undefined, status);
    const found = parse(body);
    if (typeof found !== "object" || found === null) throw new Unexpected(`no JSON for ${NAMES[kind]}`);
    return found;
  }

  /** Sent once more when the connection broke off or Polar had a problem: it only reads. */
  private async send(path: string, query: string[][], access: string): Promise<Answer> {
    const url = new URL(DATA + path);
    for (const [name = "", value = ""] of query) url.searchParams.append(name, value);
    for (let last = false; ; last = true) {
      if (this.silent >= MOST_SILENT) throw new Failed(SILENT);
      // Another request of the same question may have been told to wait
      this.polar.checkPause();
      this.count();
      let answer: Answer | undefined;
      try {
        answer = await this.polar.place.send({ method: "GET", url, headers: { Authorization: `Bearer ${access}`, Accept: "application/json", "User-Agent": USER_AGENT }, ms: DATA_MS, ...(path === "/ppi-samples" && { most: LARGE_BYTES }) });
      } catch (err) {
        if (!(err instanceof NoAnswer)) throw err;
        this.silent++;
      }
      if (answer && answer.status < 500) return answer;
      if (last || this.again >= MOST_AGAIN) {
        if (answer) return answer;
        throw new Failed(SILENT);
      }
      this.again++;
    }
  }
}

const refusedAgain = () => new Tell("Polar doesn't accept the sign-in at the moment, though it was just renewed. Try again later. If that doesn't help, the person can connect again.");

function parse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
