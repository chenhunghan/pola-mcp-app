/**
 * Everything the person does on the pages (pages.ts): saving the key of their own
 * client at Polar, signing in on Polar's own page, and ending it. None of it can
 * be done from a chat.
 */
import { exchange, NoTokens, pageOf } from "./polar/auth.js";
import { BASIC, KINDS, scopesOf } from "./polar/names.js";
import type { Polar } from "./polar/client.js";
import type { Attempt, Outcome, Store } from "./store.js";

const OUTCOMES: Record<NoTokens["why"], Outcome> = { grant: "late", client: "keys", busy: "busy", silent: "silent", unclear: "failed" };

export class Setup {
  readonly store: Store;
  private finishing: Promise<void> | undefined;
  constructor(readonly polar: Polar) {
    this.store = polar.store;
  }

  /** False when it can't be a key: it's copied from Polar's page, where neither has a space. */
  saveKeys(id: string, secret: string): boolean {
    const client = { id: id.trim(), secret: secret.trim() };
    if (![client.id, client.secret].every((text) => /^[\x21-\x7e]{1,500}$/.test(text))) return false;
    this.store.saveKeys(client);
    return true;
  }

  /** Polar's page, for this one attempt. `basic`: only for what a key from before the other kinds allows. Undefined without a key. */
  start(back: string, zone: string, basic = false): string | undefined {
    const attempt = this.store.begin(back, zone, scopesOf(basic ? BASIC : KINDS));
    return attempt && pageOf(attempt.client, attempt.back, attempt.state, attempt.asked);
  }

  /**
   * Takes what came back from Polar: only an answer to an attempt that was begun
   * here, once. Says under which name its outcome can be looked up; a second
   * time waits for the first. Undefined for anything else.
   */
  async finish(query: URLSearchParams): Promise<string | undefined> {
    const claimed = this.store.claim(query.get("state") ?? "");
    if (!claimed) return undefined;
    const { attempt, first } = claimed;
    if (first) {
      this.finishing = this.trade(attempt, query.get("code"), query.get("error"));
      await this.finishing.finally(() => (this.finishing = undefined));
    } else await this.finishing;
    return attempt.shown;
  }
  private async trade(attempt: Attempt, code: string | null, error: string | null): Promise<void> {
    if (!code) return this.store.finish(attempt, error === "access_denied" ? "no" : error === "invalid_scope" ? "scope" : "failed");
    try {
      this.store.finish(attempt, "done", await exchange(this.polar.place.send, attempt.client, code, attempt.back, this.store.now));
    } catch (err) {
      // The code isn't sent again: the person starts anew
      this.store.finish(attempt, err instanceof NoTokens ? OUTCOMES[err.why] : "failed");
      if (!(err instanceof NoTokens)) throw err;
      if (err.why === "busy") this.polar.pause(err.wait);
    }
  }
  /** The last attempt asked for everything, so asking for less can still help */
  get couldAskLess(): boolean {
    return (this.store.get("attempt")?.asked?.length ?? 0) > BASIC.length;
  }
  /** How the attempt with this name ended. Undefined when there's none, or nobody knows: the program stopped meanwhile. */
  result(shown: string): Outcome | undefined {
    const attempt = this.store.get("attempt");
    return attempt?.shown === shown ? (attempt.outcome ?? "silent") : undefined;
  }

  /** Until nothing is on its way that would be lost */
  async idle(): Promise<void> {
    await this.finishing?.catch(() => undefined);
    await this.polar.idle();
  }
}
