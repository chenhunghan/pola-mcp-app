/** Cloudflare may end the server at any moment, and people close their browser: what's lost then, and what isn't. */
import { expect, test } from "vitest";
import { POLAR_WORDS } from "../../src/words.js";
import { heading, pathOf, server } from "../support/server.js";
import { call, until } from "../support/setup.js";

const w = POLAR_WORDS.en;

test("a sign-in is saved at once: it's still there when the server ends right after", async () => {
  const at = await server();
  expect(heading(await (await at.connectPolar()).text())).toBe(w.doneTitle);
  const { access_token } = await at.connect();
  await at.restart();
  expect(await call(await at.assistant(access_token), "watch_sleep")).toContain("asleep");
});

test("the browser that hangs up while Polar's answer is on its way loses nothing", async () => {
  const at = await server();
  await at.hasKey();
  const back = pathOf(at.fake.allowAt(await at.starts()));
  const gone = new AbortController();
  at.fake.instead = async (h) => {
    if (h.path !== "/oauth/token" || gone.signal.aborted) return undefined;
    gone.abort();
    await new Promise((r) => setTimeout(r, 800));
    return undefined;
  };
  await expect(at.get(back, { signal: gone.signal })).rejects.toThrow("abort");
  const client = await at.assistant();
  await until("Polar to be connected", async () => /is connected on this server/.test(await call(client, "watch_connection")));
  // Opened once more, it says how it ended and uses nothing twice
  expect(heading(await (await at.comesBack(`${at.origin}${back}`)).text())).toBe(w.doneTitle);
  expect(at.fake.asks(/^\/oauth\/token$/)).toHaveLength(1);
});

test("an exchange that the server didn't live to see isn't sent again", async () => {
  const at = await server();
  await at.hasKey();
  const address = at.fake.allowAt(await at.starts());
  const go = at.fake.hold(/token/);
  const first = at.get(pathOf(address)).catch(() => undefined);
  await until("Polar to be asked", () => at.fake.asks(/token/).length === 1);
  await at.restart();
  go();
  await first;
  expect(heading(await (await at.comesBack(address)).text())).toBe(w.silentTitle);
  expect(at.fake.asks(/token/)).toHaveLength(1);
});

test("an assistant that hangs up during a renewal doesn't stop the next one", async () => {
  const at = await server();
  at.fake.expiresIn = 1;
  await at.connectPolar();
  at.fake.expiresIn = 43_199;
  const client = await at.assistant();
  await new Promise((r) => setTimeout(r, 1100));
  const go = at.fake.hold(/token/);
  const gone = client.callTool({ name: "watch_sleep", arguments: {} }, { timeout: 500 }).catch(() => "gone");
  await until("the renewal", () => at.fake.renewals === 1);
  expect(await gone).toBe("gone");
  const next = call(await at.assistant(), "watch_recharge");
  await new Promise((r) => setTimeout(r, 200));
  go();
  expect(await next).toContain("of 6");
  expect(at.fake.renewals).toBe(1);
});

test("nothing goes on by itself: without a question, Polar isn't asked", async () => {
  const at = await server();
  await at.connectPolar();
  const heard = at.fake.heard.length;
  await at.restart();
  await new Promise((r) => setTimeout(r, 2000));
  expect(at.fake.heard).toHaveLength(heard);
});
