/** The built command, as assistants and people start it. Its pages have the one address that Polar knows, so these run one after another. */
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import packageJson from "../package.json" with { type: "json" };
import { openStore, thisComputer, tryLock } from "../src/files.js";
import { POLAR_WORDS } from "../src/words.js";
import { computer, WITH_WAITING } from "./support/computer.js";
import { heading } from "./support/server.js";
import { call, onDisk, until } from "./support/setup.js";

vi.setConfig({ testTimeout: WITH_WAITING });

describe("an assistant", () => {
  test("gets the tools, answers, and nothing on the disk that can be read", async () => {
    const at = await computer();
    const client = await at.assistant();
    expect(client.getServerVersion()).toMatchObject({ name: packageJson.name, version: packageJson.version });
    expect(await call(client, "watch_overview")).toMatch(/^\w+day \d+ \w+ \d{4}\nSleep: asleep/);
    const s = openStore(at.folder).get("signIn")!;
    const saved = onDisk(at.folder);
    for (const secret of [s.access, s.refresh, s.client.id, s.client.secret, "asleep"]) expect(saved).not.toContain(secret);
  });

  test("two at once, at the end of the token's time: one renewal", async () => {
    const at = await computer();
    const [one, two] = await Promise.all([at.assistant(), at.assistant()]);
    openStore(at.folder).spent(openStore(at.folder).get("signIn")!.access);
    const answers = await Promise.all([call(one, "watch_recharge"), call(two, "watch_recharge"), call(one, "watch_tests"), call(two, "watch_plan")]);
    expect(answers.join("\n")).not.toMatch(/didn't answer|sign-in/);
    expect(at.fake.renewals).toBe(1);
  });

  test("isn't connected: the page opens, the person connects, and it answers without starting again", async () => {
    const at = await computer({ ready: false });
    const client = await at.assistant();
    expect(await call(client, "watch_sleep")).toMatch(/isn't connected on this computer/);
    expect(await call(client, "watch_connection")).toMatch(/A page has opened in the person's browser/);
    const person = await at.person();
    expect(person.first.origin).toBe("http://localhost:27318");
    // Another assistant's page can't open meanwhile, and says so
    expect(await call(await at.assistant(), "watch_connection")).toMatch(/isn't connected(.|\n)*already in use/);
    expect(heading(await person.connects())).toBe(POLAR_WORDS.en.doneTitle);
    expect(await call(client, "watch_sleep")).toContain("asleep");
    expect(await call(client, "watch_connection")).toMatch(/is connected on this computer since(.|\n)*To change or end the connection/);
    expect(at.opened()).toHaveLength(1);
  });

  test("goes away while a renewal is under way: it's saved before the program ends", async () => {
    const at = await computer();
    const store = openStore(at.folder);
    store.spent(store.get("signIn")!.access);
    const go = at.fake.hold(/token/);
    const client = await at.assistant();
    const asked = call(client, "watch_recharge").catch(() => undefined);
    await until("the renewal", () => at.fake.renewals === 1);
    const closing = client.close();
    await new Promise((r) => setTimeout(r, 200));
    go();
    await Promise.all([closing, asked]);
    await until("the new one to be saved", () => openStore(at.folder).get("signIn")?.refresh === at.fake.signIns[0]!.refresh);
  });
});

describe("in a terminal", () => {
  test("connect waits for the person, and reset deletes it all", async () => {
    const at = await computer({ ready: false });
    const running = at.run(["connect"]);
    await (await at.person()).connects();
    expect(await running).toMatchObject({ code: 0, stdout: expect.stringMatching(/A page has opened(.|\n)*Polar is connected\.\n$/) });
    // Only this user can read them
    if (process.platform !== "win32") for (const f of [".", ...readdirSync(at.folder)]) expect(statSync(join(at.folder, f)).mode & 0o077, f).toBe(0);
    const reset = await at.run(["reset"]);
    expect(reset).toMatchObject({ code: 0, stdout: expect.stringMatching(/Everything saved is deleted(.|\n)*account\.polar\.com/) });
    expect(openStore(at.folder).get("signIn")).toBeUndefined();
    expect(openStore(at.folder).get("keys")).toBeUndefined();
  });
  test.each([["disconnect", "Polar is disconnected."], ["delete", "Everything saved is deleted."]])("connect ends after %s too", async (action, said) => {
    const at = await computer();
    const running = at.run(["connect"]);
    const { first } = await at.person();
    await fetch(first, { method: "POST", body: new URLSearchParams({ action }), headers: { Origin: first.origin } });
    expect(await running).toMatchObject({ code: 0, stdout: expect.stringContaining(said) });
  });
  test("a damaged file is said, and reset helps", async () => {
    const at = await computer();
    writeFileSync(join(at.folder, "data.sqlite"), "this is no database, and long enough to be looked at as one".repeat(20));
    expect(await at.run([])).toMatchObject({ code: 1, stderr: expect.stringContaining("is damaged") });
    expect((await at.run(["reset"])).code).toBe(0);
    expect(await call(await at.assistant(), "watch_sleep")).toContain("isn't connected");
  });
  test("help, and an unknown word", async () => {
    const at = await computer({ ready: false });
    expect(await at.run(["--help"])).toMatchObject({ code: 0, stdout: expect.stringContaining("reset") });
    expect((await at.run(["remove"])).code).toBe(1);
  });
});

test("the lock is held by one, and let go of whatever happens", async () => {
  const at = await computer();
  const file = join(at.folder, "lock");
  const place = thisComputer(at.folder);
  let running = 0;
  await Promise.all([1, 2, 3].map(() => place.alone(async () => {
    expect(++running).toBe(1);
    expect(tryLock(file)).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20));
    running--;
  })));
  await expect(place.alone(async () => { throw new Error("no"); })).rejects.toThrow("no");
  const lock = tryLock(file);
  expect(lock).toBeDefined();
  lock?.release();
});
