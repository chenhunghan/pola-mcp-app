/** The whole way in a real browser, as a person goes it. Each page is checked against WCAG 2.2 AA, and on a narrow screen. */
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Connect } from "../../src/local/connect.js";
import { AUTHORIZE } from "../../src/polar/names.js";
import { FIELDS, POLAR_WORDS } from "../../src/words.js";
import { WORDS } from "../../src/worker/words.js";
import type { FakePolar } from "../emulator/polar.js";
import { accessible, OFFLINE } from "../support/browser.js";
import { here } from "../support/here.js";
import { PIN, server } from "../support/server.js";
import { call, later } from "../support/setup.js";

let browser: Browser;
beforeAll(async () => void (browser = await chromium.launch(OFFLINE)));
afterAll(() => browser?.close());

/** A person with their browser. Everything outside our own pages is imitated in it. */
async function person(fake: FakePolar, options: BrowserContextOptions) {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], timezoneId: "Europe/Helsinki", ...options });
  later(() => context.close());
  const errors: string[] = [];
  context.on("console", (m) => m.type() === "error" && !/status of 400|ERR_/.test(m.text()) && errors.push(m.text()));
  const html = (body: string) => ({ contentType: "text/html", body: `<title>x</title>${body}` });
  await context.route("https://admin.polaraccesslink.com/**", (route) => route.fulfill(html("<h1>Clients</h1>")));
  // Polar's own page, at an address of its own: from there a browser brings no cookie of ours along
  await context.route(/\/go\?/, async (route) => {
    // The person's own days, wherever the server is
    expect(new URL(route.request().url()).searchParams.get("zone")).toBe("Europe/Helsinki");
    const to = (await route.fetch({ maxRedirects: 0 })).headers()["location"]!;
    expect(to.startsWith(AUTHORIZE)).toBe(true);
    return route.fulfill(html(`<script>location.href=${JSON.stringify(to)}</script>`));
  });
  await context.route(`${AUTHORIZE}*`, (route) => route.fulfill(html(`<h1>Polar</h1><a href="${fake.allowAt(route.request().url()).replaceAll("&", "&amp;")}">Accept</a>`)));
  /** On the page with this heading, which everyone can use */
  const on = async (page: Page, title: string) => {
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    await accessible(page);
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 640 });
    const wide = (await page.evaluate("document.documentElement.scrollWidth")) as number;
    await page.setViewportSize(size);
    expect({ title, wide }).toEqual({ title, wide: 320 });
  };
  const press = (page: Page, name: string) => page.getByRole("link", { name, exact: true }).or(page.getByRole("button", { name, exact: true })).click();
  const clipboard = (page: Page) => page.evaluate("navigator.clipboard.readText()") as Promise<string>;

  /** From the page about the key to the one after Polar's own */
  const connects = async (page: Page, language: "en" | "fi") => {
    const w = POLAR_WORDS[language];
    await on(page, w.keyTitle);
    // Polar opens beside it, and this tab goes on to what its form asks for
    const [admin] = await Promise.all([context.waitForEvent("page"), press(page, w.openPolar)]);
    await admin.getByRole("heading", { name: "Clients" }).waitFor();
    expect(await admin.evaluate("[document.referrer, window.opener]")).toEqual(["", null]);
    await admin.close();
    await on(page, w.youTitle);
    await press(page, w.next);
    await on(page, w.appTitle);
    const copied: string[] = [];
    for (const name of [FIELDS.name, FIELDS.description, FIELDS.back]) {
      await press(page, `${w.copy}: ${name}`);
      await page.getByRole("button", { name: w.copied }).nth(copied.length).waitFor();
      copied.push(await clipboard(page));
    }
    await press(page, w.haveIt);
    const { id, secret } = fake.register(copied[2]!);
    await on(page, w.pasteTitle);
    await page.getByLabel(FIELDS.id).fill(id);
    await page.getByLabel(FIELDS.secret).fill("with a space");
    await press(page, w.next);
    await page.getByText(w.notAKey).waitFor();
    await on(page, w.pasteTitle);
    await page.getByLabel(FIELDS.id).fill(id);
    await page.getByLabel(FIELDS.secret).fill(secret);
    await page.keyboard.press("Enter");
    await on(page, w.connectTitle);
    await press(page, w.goOn);
    await page.getByRole("heading", { name: "Polar", exact: true }).waitFor();
    await page.getByRole("link", { name: "Accept" }).click();
    await on(page, w.doneTitle);
    expect(page.url()).not.toMatch(/code=|state=/);
    // Loading it again only says it again
    await page.reload();
    await on(page, w.doneTitle);
    expect(fake.asks(/token/)).toHaveLength(1);
  };
  return { context, errors, on, press, clipboard, connects };
}

test.each([
  ["fi", "fi-FI", "dark"],
  ["en", "en-GB", "light"],
] as const)("from the server's plain address to an answer, by the pages' own links and buttons, in %s", async (language, locale, colorScheme) => {
  const [w, p] = [WORDS[language], POLAR_WORDS[language]];
  const at = await server();
  const { context, errors, on, press, clipboard, connects } = await person(at.fake, { locale, colorScheme });
  const page = await context.newPage();
  /** What the person types into the address bar: this, once, and nothing else */
  await page.goto(at.origin);
  await on(page, w.enterPin);
  await page.getByLabel(w.pin).fill("0000");
  await page.keyboard.press("Enter");
  await page.getByText(w.wrongPin).waitFor();
  await on(page, w.enterPin);
  await page.keyboard.type(PIN);
  await page.keyboard.press("Enter");
  await connects(page, language);

  // On to an assistant
  await press(page, p.connectOne);
  await on(page, w.which);
  await press(page, "Claude");
  await on(page, w.copyAddress);
  await press(page, w.copy);
  await on(page, w.addIn("Claude"));
  const address = await clipboard(page);

  // What Claude does with that address
  let back = "";
  await context.route("https://claude.ai/**", (route) => {
    back = route.request().url();
    return route.fulfill({ body: "back" });
  });
  expect(address).toBe(`${at.origin}/mcp`);
  const app = await at.asking();
  await page.goto(at.origin + app.page);
  await on(page, w.letUse("Claude"));
  await page.getByLabel(w.pin).fill(PIN);
  await press(page, w.allow);
  await page.waitForURL("https://claude.ai/**");
  const client = await at.assistant((await app.exchange(new URL(back).searchParams.get("code")!)).access_token);
  expect(await call(client, "watch_sleep")).toMatch(/^Night to .+: asleep \d h/);

  // Later: the same address again, and everything can be reached from it
  const said = /https?:\/\/\S+/.exec(await call(client, "watch_connection"))![0];
  expect(said).toBe(`${at.origin}/polar`);
  await page.goto(said);
  await on(page, p.doneTitle);
  await page.goto(at.origin);
  await on(page, w.which);
  await press(page, w.settings);
  await on(page, w.settings);
  await page.getByRole("link", { name: w.assistants }).click();
  await on(page, w.whoCan);
  await press(page, w.back);
  await page.getByRole("link", { name: /^Polar/ }).click();
  await on(page, p.doneTitle);
  await press(page, p.disconnect);
  await on(page, p.disconnectTitle);
  await press(page, p.disconnect);
  await on(page, p.disconnected);
  expect(await call(client, "watch_sleep")).toContain("isn't connected on this server");
  expect(errors).toEqual([]);
});

test("on a person's own computer", async () => {
  const h = await here({ connected: false, now: Date.now() });
  const connect = new Connect(h.setup, () => undefined, 26_100 + (process.pid % 900));
  later(() => connect.close());
  const { context, errors, connects } = await person(h.fake, { locale: "en-US" });
  const page = await context.newPage();
  await page.goto(await connect.start());
  await connects(page, "en");
  expect(await h.ask("watch_sleep")).toMatch(/^Night to .+: asleep \d h/);
  expect(errors).toEqual([]);
});
