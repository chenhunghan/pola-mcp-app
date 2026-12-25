/** The whole program in the test's own process, with a clock that can be moved, against the imitation. */
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { type Database, Kept, type Value } from "../../src/kept.js";
import { Keys } from "../../src/keys.js";
import type { Place } from "../../src/place.js";
import { Polar } from "../../src/polar/client.js";
import type { Call } from "../../src/polar/client.js";
import { createServer } from "../../src/server.js";
import { Setup } from "../../src/setup.js";
import { Store } from "../../src/store.js";
import type { Profile } from "../emulator/person.js";
import { FakePolar } from "../emulator/polar.js";

export const BACK = "http://localhost:27318/polar/back";
export const SECRET = "a secret of at least 32 characters, only for tests";
/** A Friday afternoon in winter */
export const FRIDAY = Date.parse("2026-12-25T14:05:00+02:00");

export function memory(): Database {
  const db = new DatabaseSync(":memory:");
  return {
    all: (sql, ...values: Value[]) => db.prepare(sql).all(...values) as Record<string, unknown>[],
    run: (sql, ...values: Value[]) => Number(db.prepare(sql).run(...values).changes),
    whole(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        db.exec("COMMIT");
        return result;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

export interface Here {
  fake: FakePolar;
  clock: { now: number };
  db: Database;
  store: Store;
  polar: Polar;
  setup: Setup;
  /** What the server says to a tool call, as an assistant sees it */
  ask(tool: string, args?: Record<string, unknown>): Promise<string>;
  raw(tool: string, args?: Record<string, unknown>): Promise<{ text: string; error: boolean }>;
  client: Client;
}

/** `connected`: the person has done it all already */
export async function here({ profile = "full" as Profile, now = FRIDAY, zone = "Europe/Helsinki", connected = true, fake = new FakePolar(profile), db = memory(), secret = SECRET } = {}): Promise<Here> {
  const clock = { now };
  fake.now = () => clock.now;
  fake.zone = zone;
  const store = new Store(new Kept(db, new Keys(secret), () => clock.now));
  // One at a time, as the lock of a computer does
  let last: Promise<unknown> = Promise.resolve();
  const place: Place = { here: "here", send: fake.send, alone: (run) => (last = last.then(run, run)) as ReturnType<typeof run> };
  const polar = new Polar(store, place);
  const setup = new Setup(polar);
  if (connected) await connect(setup, fake, zone);
  const [mine, its] = InMemoryTransport.createLinkedPair();
  await createServer(polar, async () => "The page: http://localhost:27318/").connect(its);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(mine);
  const raw = async (tool: string, args: Record<string, unknown> = {}) => {
    const { content, isError } = await client.callTool({ name: tool, arguments: args });
    return { text: (content as { text: string }[])[0]?.text ?? "", error: isError === true };
  };
  return { fake, clock, db, store, polar, setup, client, raw, ask: async (tool, args) => (await raw(tool, args)).text };
}

/** Saves a key, signs in and comes back. Says how it ended. */
export async function connect(setup: Setup, fake: FakePolar, zone = "Europe/Helsinki", at: { without?: string[]; no?: boolean } = {}, basic = false): Promise<string | undefined> {
  const { id, secret } = fake.register(BACK);
  setup.saveKeys(id, secret);
  const back = fake.allowAt(setup.start(BACK, zone, basic)!, at);
  const shown = await setup.finish(new URL(back).searchParams);
  return shown && setup.result(shown);
}
export const beginCall = (h: Here): Call => h.polar.begin();
