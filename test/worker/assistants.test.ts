/** What assistants meet: OAuth, the tools, and the same answers as from a person's own computer. */
import { describe, expect, test, vi } from "vitest";
import { LARGE_BYTES, MOST_BYTES } from "../../src/polar/send.js";
import { passOn } from "../../src/worker/pass-on.js";
import { dataOf, PROFILES } from "../emulator/person.js";
import { computer, WITH_WAITING } from "../support/computer.js";
import { field, heading, PIN, server } from "../support/server.js";
import { call, onDisk } from "../support/setup.js";

vi.setConfig({ testTimeout: WITH_WAITING });

const mcp = (origin: string, headers: Record<string, string> = {}) =>
  fetch(`${origin}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });

describe("connecting", () => {
  test("nobody gets in without a token, and everyone hears where to get one", async () => {
    const at = await server();
    const res = await mcp(at.origin, { "X-Connected": "made-up" });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("resource_metadata");
    const metadata = (await (await fetch(`${at.origin}/.well-known/oauth-authorization-server`)).json()) as { registration_endpoint: string };
    expect(metadata.registration_endpoint).toBe(`${at.origin}/register`);
    expect((await at.get("/nothing")).status).toBe(404);
    const guide = await (await at.get("/muse.md")).text();
    expect(guide).toContain(`${at.origin}/mcp`);
    // Access lasts an hour, so an assistant that never refreshes it would be out
    expect(guide).toContain(`\`${at.origin}/token\`, for exchanging the code after sign-in and for refreshing access later, never for registering`);
  });

  test("Muse's guide leaves the list of tools to the server", async () => {
    const at = await server();
    const guide = await (await at.get("/muse.md")).text();
    const { tools } = await (await at.assistant()).listTools();
    expect(tools.length).toBeGreaterThan(0);
    // The server gives the list of tools: one in the guide misses what an update adds, and so does an allow-list
    expect(tools.filter(({ name }) => guide.includes(name))).toEqual([]);
    expect(guide).not.toMatch(/allow-?list|\ballow\s+(?:these|it|them|all|the)\b|allowed for good/i);
  });

  test("another browser can't allow what this one was asked, and a second press connects nothing more", async () => {
    const at = await server();
    const app = await at.asking();
    const id = field(await (await at.get(app.page)).text(), "id");
    const cookies = new Map(at.cookies);
    at.cookies.clear();
    expect((await at.send("/authorize", { id, pin: PIN })).status).toBe(400);
    for (const [name, value] of cookies) at.cookies.set(name, value);
    const answers = await Promise.all([1, 2].map(async () => (await at.get("/authorize", { method: "POST", body: new URLSearchParams({ id, pin: PIN }), headers: { Cookie: [...cookies].map((c) => c.join("=")).join("; ") } })).status));
    expect(answers.sort()).toEqual([200, 409]);
    await at.open();
    expect([...(await (await at.get("/settings?show=assistants")).text()).matchAll(/class="pick"/g)]).toHaveLength(1);
  });

  test("a disconnected assistant is out at once, also with tokens it still has", async () => {
    const at = await server();
    const app = await at.connect();
    expect((await mcp(at.origin, { Authorization: `Bearer ${app.access_token}` })).status).toBe(200);
    await at.open();
    const id = /app=([^"]+)"/.exec(await (await at.get("/settings?show=assistants")).text())![1]!;
    await at.send("/settings", { action: "disconnect", app: id });
    expect((await mcp(at.origin, { Authorization: `Bearer ${app.access_token}` })).status).toBe(401);
    expect((await app.renew(app.refresh_token)).ok).toBe(false);
  });

  test("a renewal that brings a disconnected assistant back in the OAuth library's storage doesn't let it in", async () => {
    const at = await server();
    const [gone, other] = [await at.connect(), await at.connect()];
    // Only what the object remembers, as if the library's own deletion had been overwritten
    const namespace = await at.mf.getDurableObjectNamespace("OWN");
    const object = namespace.get(namespace.idFromName("owner")) as unknown as { disconnect(grant: string): Promise<void> };
    await object.disconnect(gone.access_token.split(":")[1]!);
    const status = async (app: typeof gone) => [(await mcp(at.origin, { Authorization: `Bearer ${app.access_token}`, "X-Connected": "another" })).status, (await app.renew(app.refresh_token)).status];
    expect([await status(gone), await status(other)]).toEqual([[401, 400], [200, 200]]);
  });

  test("few apps can register, and errors lead only to addresses that are known", async () => {
    const at = await server();
    for (let i = 0; i < 5; i++) await at.register();
    await expect(at.register()).rejects.toThrow("429");
    const odd = await at.get("/authorize?client_id=none&redirect_uri=https://evil.example/&response_type=code");
    expect([odd.status, odd.headers.get("Location")]).toEqual([400, null]);
  });

  test("plain HTTP is moved to HTTPS, except on the developer's own computer", async () => {
    const at = await server();
    const res = await at.mf.dispatchFetch("http://polar.example.workers.dev/settings?a=1", { redirect: "manual" });
    expect([res.status, res.headers.get("Location")]).toEqual([308, "https://polar.example.workers.dev/settings?a=1"]);
    expect((await at.mf.dispatchFetch("https://a_b.example/")).status).toBe(404);
  });
});

/** Every tool with what matters about its arguments. */
const QUESTIONS: [name: string, args?: Record<string, unknown>][] = [
  ["watch_overview"],
  ["watch_overview", { days: 7 }],
  ["watch_sleep"],
  ["watch_recharge"],
  ["watch_recharge", { from: "yesterday" }],
  ["watch_workouts", { limit: 50, from: "" }],
  ["watch_workouts", { sport: "golf" }],
  ["watch_workout"],
  ["watch_workout", { id: "none" }],
  ["watch_activity", { from: null }],
  ["watch_heart_rate"],
  ["watch_tests"],
  ["watch_temperature"],
  ["watch_plan"],
  ["watch_plan", { saved: true }],
  ["watch_diary"],
  ["watch_heartbeats"],
  ["watch_worn", { from: "", to: null }],
  ["watch_profile"],
  ["watch_profile", { sport: "run" }],
  ["watch_sync"],
];

describe("the same as on a person's own computer", () => {
  test.each(PROFILES)("all tools, with the same answers, for a watch that is %s", async (profile) => {
    const [here, there] = [await computer({ profile }), await server({ profile })];
    await there.connectPolar();
    const [mine, theirs] = [await here.assistant(), await there.assistant()];
    expect(theirs.getInstructions()).toBe(mine.getInstructions());
    const tools = (await mine.listTools()).tools;
    expect((await theirs.listTools()).tools).toEqual(tools);
    expect(new Set([...QUESTIONS.map(([name]) => name), "watch_connection"])).toEqual(new Set(tools.map((t) => t.name)));
    // The clock may have moved on between the two
    const now = Date.now();
    for (const at of [here, there]) at.fake.data = dataOf(profile, now, at.fake.zone);
    for (const [name, args] of QUESTIONS) {
      const [a, b] = await Promise.all([mine, theirs].map((client) => client.callTool({ name, arguments: args ?? {} })));
      const same = (answer: unknown) => JSON.parse(JSON.stringify(answer).replace(/until \d+:\d\d|About: [^.]*/g, "NOW"));
      expect({ name, args, ...same(b) }).toEqual({ name, args, ...same(a) });
    }
    const connection = async (client: typeof mine) => (await call(client, "watch_connection")).split("\n").filter((line) => !line.includes("http"));
    expect((await connection(theirs)).join("\n").replace("on this server", "on this computer")).toBe((await connection(mine)).join("\n"));
  });

  test("a day of beats may have 20 MB, and everything else 10", async () => {
    const [here, there] = [await computer(), await server()];
    await there.connectPolar();
    const days = JSON.stringify({ dailyPpiSamples: [{ date: "2026-12-24", ppiSamplesPerDevice: [] }] });
    for (const at of [{ client: await here.assistant(), fake: here.fake }, { client: await there.assistant(), fake: there.fake }]) {
      const beats = async (bytes: number) => {
        at.fake.instead = (h) => (h.path.endsWith("/ppi-samples") ? { body: days.padEnd(bytes) } : undefined);
        return call(at.client, "watch_heartbeats", { day: "2026-12-24" });
      };
      expect(await beats(MOST_BYTES + 1000)).toContain("Polar has no beat-to-beat intervals for 24 December");
      expect(await beats(LARGE_BYTES)).toContain("Polar has no beat-to-beat intervals for 24 December");
      expect(await beats(LARGE_BYTES + 1)).toContain("an answer over 20 MB");
      at.fake.instead = (h) => (h.path.endsWith("/nightly-recharge-results") ? { body: "{}".padEnd(MOST_BYTES + 1) } : undefined);
      expect(await call(at.client, "watch_recharge")).toContain("an answer over 10 MB");
    }
  });

  test("an assistant that speaks the newest protocol gets it", async () => {
    const at = await server();
    await at.connectPolar();
    // Without this the client asks for the old one, and with it goes back to that when the server refuses the new one
    const client = await at.assistant(undefined, { versionNegotiation: { mode: "auto" } });
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect((await client.listTools()).tools).toHaveLength(16);
    expect(await call(client, "watch_sleep")).toContain("asleep");
  });

  test("what's passed on of a request is the protocol's, never the token or a cookie", () => {
    const sent = { Accept: "application/json", "Content-Type": "application/json", "Last-Event-ID": "7", "Mcp-Method": "tools/call", "Mcp-Name": "watch_sleep", "MCP-Protocol-Version": "2026-07-28" };
    const others = { Authorization: "Bearer a:b:c", Cookie: "session=1", "X-Connected": "made-up", "X-Mcp-Other": "1", "CF-Connecting-IP": "192.0.2.7", "User-Agent": "Test" };
    expect(Object.fromEntries(passOn(new Headers({ ...sent, ...others }), "b"))).toEqual(Object.fromEntries(new Headers({ ...sent, "X-Connected": "b" })));
  });

  test("connecting Polar: an address, and no way around the PIN", async () => {
    const at = await server();
    const client = await at.assistant();
    expect(await call(client, "watch_sleep")).toContain("Polar isn't connected on this server");
    expect(await call(client, "watch_connection")).toContain(`The person has to open their server's own page: ${at.origin}/polar\nIt asks for their server's PIN`);
    at.cookies.clear();
    expect(heading(await (await at.get("/polar")).text())).toBe("Enter your PIN");
    expect(at.fake.heard).toEqual([]);
  });
});

test("writes nothing to a log, and no key, token or value to the storage as it is", async () => {
  const at = await server();
  await at.connectPolar();
  const { access_token } = await at.connect();
  const client = await at.assistant(access_token);
  expect(await call(client, "watch_workouts")).toContain("Running");
  // What usually makes programs write to a log: a wrong token, a wrong PIN, wrong questions, and answers that nobody understands
  await mcp(at.origin, { Authorization: "Bearer wrong" });
  await fetch(`${at.origin}/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: "a:b:c" }) });
  await fetch(`${at.origin}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: "{" });
  await at.send("/settings", { pin: "0000", to: "/settings" });
  await call(client, "watch_sleep", { from: "x" });
  at.fake.instead = () => ({ status: 200, body: "<html>" });
  await call(client, "watch_sleep");
  expect(at.logs).toEqual([]);

  await at.mf.dispose();
  const saved = onDisk(at.folder);
  expect(saved.length).toBeGreaterThan(10_000);
  const [signIn] = at.fake.signIns;
  const { id, secret } = [...at.fake.apps].map(([id, app]) => ({ id, secret: app.secret }))[0]!;
  for (const hidden of [access_token, signIn!.access, signIn!.refresh, id, secret, "asleep", "Running", "Helsinki"]) expect(saved, hidden).not.toContain(hidden);
});

describe("an answer that isn't one", () => {
  const withRecharge = async (reply: { status?: number; body?: string; headers?: Record<string, string> }) => {
    const at = await server();
    await at.connectPolar();
    at.fake.instead = (h) => (h.path.endsWith("/nightly-recharge-results") ? reply : undefined);
    return { at, answer: await call(await at.assistant(), "watch_recharge") };
  };
  test("isn't followed elsewhere", async () => {
    const { at, answer } = await withRecharge({ status: 302, headers: { Location: "https://elsewhere.example/x" } });
    expect(answer).toContain("status 302");
    expect(at.fake.heard.map((h) => h.host)).not.toContain("elsewhere.example");
  });
  test("over the limit it's refused: what came before the limit doesn't pass for all of it", async () => {
    expect((await withRecharge({ body: `{}${" ".repeat(1000)}` })).answer).toContain("Polar has no Nightly Recharge");
    const { answer } = await withRecharge({ body: `{}${" ".repeat(MOST_BYTES)}` });
    expect(answer).toContain("an answer over 10 MB");
  });
});
