/**
 * The one object that does everything: it keeps the sign-in at Polar, asks Polar,
 * and answers the assistants. There's one named "owner", and a second one,
 * "keyring", that only keeps the key.
 */
import { DurableObject } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Language } from "../html.js";
import { type Database, Kept } from "../kept.js";
import type { Keys } from "../keys.js";
import { polarPages } from "../pages.js";
import type { Place } from "../place.js";
import { Polar } from "../polar/client.js";
import { BACK_PATH } from "../polar/names.js";
import { createServer } from "../server.js";
import { Setup } from "../setup.js";
import { Store } from "../store.js";
import { type Env, keysOf, newKey } from "./env.js";
import { fetchOnce } from "./fetch-once.js";
import { GRANT } from "./pass-on.js";
import { type Connecting, Vault } from "./vault.js";
import { WORDS } from "./words.js";

/** The SDK's own logger writes to the console */
const QUIET = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

export function databaseOf(storage: DurableObjectStorage): Database {
  const all: Database["all"] = (sql, ...values) => storage.sql.exec(sql, ...values).toArray();
  return {
    all,
    run(sql, ...values) {
      all(sql, ...values);
      return Number(all("SELECT changes() AS n")[0]?.["n"]);
    },
    whole: (work) => storage.transactionSync(work),
  };
}

/** One at a time, in the order they came. */
function queue(): Place["alone"] {
  let last: Promise<unknown> = Promise.resolve();
  return (run) => {
    const next = last.then(run);
    last = next.catch(() => undefined);
    return next;
  };
}

/** What a page of the person's asks for, as it can be passed between Worker and object */
export interface Asked {
  origin: string;
  path: string;
  query: string;
  form: string | undefined;
  language: Language;
  /** Whether an assistant is connected */
  assistant: boolean;
  zone: string | undefined;
}

export class OwnServer extends DurableObject<Env> {
  private parts: { vault: Vault; polar: Polar; setup: Setup } | undefined;

  /** Only asked of the object "keyring". */
  madeKey(): string {
    const database = databaseOf(this.ctx.storage);
    database.run("CREATE TABLE IF NOT EXISTS made (one INTEGER PRIMARY KEY CHECK (one = 1), key TEXT NOT NULL)");
    database.run("INSERT OR IGNORE INTO made VALUES (1, ?)", newKey());
    return String(database.all("SELECT key FROM made")[0]?.["key"]);
  }

  /** Kept once they're made, never as a promise: the request that began it can end first. */
  private async open() {
    const keys = await keysOf(this.env);
    return (this.parts ??= this.make(keys));
  }
  private make(keys: Keys) {
    const kept = new Kept(databaseOf(this.ctx.storage), keys);
    const polar = new Polar(new Store(kept), { here: "on this server", send: fetchOnce, alone: queue() });
    return { vault: new Vault(kept, keys, this.env.OWNER_PIN), polar, setup: new Setup(polar) };
  }

  /** What was begun is finished, also when the one who asked has gone. */
  private finish<T>(work: Promise<T>): Promise<T> {
    this.ctx.waitUntil(work.catch(() => undefined));
    return work;
  }

  /** An assistant's request, already checked by index.ts. */
  override async fetch(request: Request): Promise<Response> {
    const { vault, polar } = await this.open();
    if (vault.isDisconnected(request.headers.get(GRANT) ?? "")) return new Response(null, { status: 401 });
    const { origin } = new URL(request.url);
    const wayIn = async (needed: boolean) => (needed ? `The person has to open their server's own page: ${origin}/polar\nIt asks for their server's PIN and leads them on.` : `To change or end it, the person can open their server's own page: ${origin}/polar`);
    return this.finish(createMcpHandler(() => createServer(polar, wayIn), { logger: QUIET }).fetch(request));
  }

  /** One of the pages about Polar (pages.ts). settings.ts has checked the PIN, and that a form is from here. */
  async polarPage({ origin, path, query, form, language, assistant, zone }: Asked): Promise<Response> {
    const { setup } = await this.open();
    return this.finish(
      polarPages(setup, {
        path,
        query: new URLSearchParams(query),
        form: form === undefined ? undefined : new URLSearchParams(form),
        language,
        to: (below, more = {}) => {
          const search = new URLSearchParams(more).toString();
          return `/polar${below && `/${below}`}${search && `?${search}`}`;
        },
        back: origin + BACK_PATH,
        zone,
        inside: true,
        home: { settings: "/settings", assistants: assistant ? undefined : "/", deletedMore: WORDS[language].deletedMore },
      }),
    );
  }

  // For the other pages

  async checkPin(typed: string, address: string) {
    return (await this.open()).vault.checkPin(typed, address);
  }
  async allow(...limits: Parameters<Kept["allow"]>) {
    return (await this.open()).vault.allow(...limits);
  }
  async settingsRound() {
    return (await this.open()).vault.settingsRound();
  }
  async closeSettings() {
    (await this.open()).vault.closeSettings();
  }
  async connecting(what: Connecting) {
    return (await this.open()).vault.connecting(what);
  }
  async connection(id: string, browser: string) {
    return (await this.open()).vault.connection(id, browser);
  }
  async connected(id: string) {
    return (await this.open()).vault.connected(id);
  }
  async disconnect(grant: string) {
    (await this.open()).vault.disconnect(grant);
  }
  async areDisconnected(grants: string[]) {
    const { vault } = await this.open();
    return grants.map(vault.isDisconnected);
  }
  async connectedToPolar(): Promise<boolean> {
    return (await this.open()).polar.store.get("signIn") !== undefined;
  }
}
