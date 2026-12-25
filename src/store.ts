/** What's kept about the person: their client at Polar, the sign-in, and little else. No health data. Everything is sealed (keys.ts). */
import { randomId, same } from "./keys.js";
import type { Kept } from "./kept.js";
import type { Tokens } from "./polar/auth.js";

/** The person's own client at Polar */
export interface Client {
  id: string;
  secret: string;
}
export interface SignIn extends Tokens {
  /** Tells one sign-in from another. v4 gives no id of the account */
  n: string;
  /** The client that it was made with: newer keys can be saved before a new sign-in is complete */
  client: Client;
  since: number;
  /** What Polar was asked for. Missing before 0.2 */
  asked?: string[];
  /** When a renewal was sent whose outcome isn't known */
  tried?: number | undefined;
  /** Polar doesn't take the client's secret any more */
  refused?: true | undefined;
}
/** A connection that the person has begun */
export interface Attempt {
  state: string;
  until: number;
  /** The address that Polar sends them back to */
  back: string;
  client: Client;
  zone: string;
  asked: string[];
  /** Under which the browser is shown how it ended */
  shown: string;
  used?: true;
  outcome?: Outcome;
}
/** `keys`: Polar doesn't know the client. `late`: the code isn't good any more. `scope`: the client may not ask for this. `silent`: nobody knows */
export type Outcome = "done" | "no" | "keys" | "late" | "scope" | "silent" | "busy" | "failed";

interface Notes {
  keys: Client;
  signIn: SignIn;
  attempt: Attempt;
  /** Polar said that the sign-in is over */
  ended: true;
  zone: string;
  /** Polar asked to wait until then */
  paused: number;
  /** Names of sports by their id */
  sports: Record<string, string>;
}

const DAY = 86_400_000;
const ATTEMPT_MS = 10 * 60_000;
/** How an attempt ended can be looked at a little longer */
const SHOWN_MS = 60 * 60_000;
const HOUR = 3_600_000;

export class Store {
  readonly now: () => number;
  constructor(private kept: Kept) {
    this.now = kept.now;
  }

  get = <K extends keyof Notes>(name: K): Notes[K] | undefined => this.kept.get<Notes[K]>(`my ${name}`);
  private put = <K extends keyof Notes>(name: K, value: Notes[K], ms?: number): void => this.kept.put(`my ${name}`, value, ms);
  private remove = (...names: (keyof Notes)[]): void => names.forEach((name) => void this.kept.remove(`my ${name}`));

  // The person's own keys

  /** An attempt with the old ones is worth nothing from here on. The sign-in stays until a new one is complete. */
  saveKeys(client: Client): void {
    this.kept.whole(() => {
      // Polar's limits are for each client
      if (this.get("keys")?.id !== client.id) this.remove("paused");
      this.put("keys", client);
      this.remove("attempt");
    });
  }

  // Connecting

  begin(back: string, zone: string, asked: string[]): Attempt | undefined {
    return this.kept.whole(() => {
      const keys = this.get("keys");
      if (!keys) return undefined;
      const attempt: Attempt = { state: randomId(32), until: this.now() + ATTEMPT_MS, back, client: { id: keys.id, secret: keys.secret }, zone, asked, shown: randomId() };
      this.put("attempt", attempt, SHOWN_MS);
      return attempt;
    });
  }
  /** The attempt that this answers, used up in the same step. `first`: false for a second time. */
  claim(state: string): { attempt: Attempt; first: boolean } | undefined {
    return this.kept.whole(() => {
      const attempt = this.get("attempt");
      if (!attempt || !same(state, attempt.state)) return undefined;
      if (attempt.used) return { attempt, first: false };
      if (attempt.until <= this.now()) return undefined;
      this.put("attempt", { ...attempt, used: true }, SHOWN_MS);
      return { attempt, first: true };
    });
  }
  /** Notes how it ended, with the sign-in when there is one. Not when the attempt has gone: other keys, a newer attempt and ending it all take it away. That the old sign-in ended meanwhile doesn't matter. */
  finish(attempt: Attempt, outcome: Outcome, tokens?: Tokens): void {
    this.kept.whole(() => {
      if (this.get("attempt")?.state !== attempt.state) return;
      this.put("attempt", { ...attempt, used: true, outcome }, SHOWN_MS);
      if (!tokens) return;
      this.put("signIn", { ...tokens, n: randomId(), client: attempt.client, since: this.now(), asked: attempt.asked });
      this.put("zone", attempt.zone);
      this.remove("ended");
    });
  }

  // The sign-in

  private change(refresh: string, change: (signIn: SignIn) => SignIn | undefined): boolean {
    return this.kept.whole(() => {
      const now = this.get("signIn");
      if (now?.refresh !== refresh) return false;
      const next = change(now);
      if (next) this.put("signIn", next);
      else this.remove("signIn");
      return true;
    });
  }
  /** Written before a renewal is sent, so that also one whose answer is lost with this program is known of */
  trying = (refresh: string): boolean => this.change(refresh, (s) => ({ ...s, tried: this.now() }));
  /** Polar gave a clear answer, but no tokens: `refused` says that it's about the keys. */
  answered = (refresh: string, refused: boolean): boolean => this.change(refresh, (s) => ({ ...s, tried: undefined, ...(refused && { refused }) }));
  /** False when it isn't the current one any more: ended, or another one by now */
  renewed = (refresh: string, tokens: Tokens): boolean => this.change(refresh, (s) => ({ ...s, tried: undefined, refused: undefined, ...tokens, scopes: tokens.scopes ?? s.scopes }));
  /** Polar says that it's over. */
  end = (refresh: string): boolean =>
    this.change(refresh, () => {
      this.put("ended", true);
      return undefined;
    });
  /** Polar refused this access token: the next request needs a new one. */
  spent(access: string): void {
    this.kept.whole(() => {
      const now = this.get("signIn");
      if (now?.access === access) this.put("signIn", { ...now, ends: 0, early: 0 });
    });
  }

  /** The person ends it here. One that's on its way isn't saved then. */
  disconnect(): void {
    this.kept.whole(() => this.remove("signIn", "attempt", "ended", "zone"));
  }
  /** Everything about the person and their keys */
  forget(): void {
    this.kept.whole(() => this.kept.removeAll("my "));
  }

  // Waiting, and names

  pause(until: number): void {
    if (until > (this.get("paused") ?? 0)) this.put("paused", until, Math.max(HOUR, until - this.now()));
  }
  get pausedUntil(): number | undefined {
    const until = this.get("paused");
    return until !== undefined && until > this.now() ? until : undefined;
  }
  saveSports = (names: Record<string, string>): void => this.put("sports", names, 30 * DAY);
}
