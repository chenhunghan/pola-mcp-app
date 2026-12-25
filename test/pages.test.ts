/** The pages on a person's own computer: who gets in, and what they say. */
import { request } from "node:http";
import { describe, expect, test } from "vitest";
import { Connect } from "../src/local/connect.js";
import { POLAR_WORDS } from "../src/words.js";
import { connectionReport } from "../src/reports/connection.js";
import { connect, here } from "./support/here.js";
import { everyPolarPage, OTHER, ownWords } from "./support/polar-pages.js";
import { heading } from "./support/server.js";
import { seePage } from "./support/pages.js";
import { later } from "./support/setup.js";

/** Another one for each test: 47318 is for the program itself */
let next = 48_000 + (process.pid % 1000) * 10;
async function pages(o: Parameters<typeof here>[0] = { connected: false }) {
  const h = await here({ now: Date.now(), ...o });
  const opened: string[] = [];
  const port = next++;
  const page = new Connect(h.setup, (url) => opened.push(url), port);
  later(() => page.close());
  const first = new URL(await page.start());
  const t = first.searchParams.get("t")!;
  const origin = first.origin;
  const get = (path: string, headers: Record<string, string> = {}) => fetch(`${origin}/${path}${path.includes("?") ? "&" : "?"}t=${t}`, { redirect: "manual", headers });
  const send = (form: Record<string, string>, headers: Record<string, string> = {}) => fetch(`${origin}/?t=${t}`, { method: "POST", redirect: "manual", body: new URLSearchParams(form), headers: { Origin: origin, ...headers } });
  return { ...h, page, port, opened, first, origin, t, get, send, back: `${origin}/polar/back` };
}

test.each(["en", "fi"] as const)("every page, in %s", async (language) => {
  const p = await pages();
  const headers = { "Accept-Language": language };
  await everyPolarPage({
    fake: p.fake,
    language,
    back: p.back,
    get: (path) => p.get(path, headers),
    send: (form) => p.send(form, headers),
    returns: (address) => fetch(address, { headers }),
    see: async (res, title, options, status = 200) => {
      const html = await seePage(await res, `Computer ${language}`, title, options);
      expect({ title: heading(html), status: (await res).status }).toEqual({ title, status });
      expect(OTHER[language].exec(ownWords(html))?.[0]).toBeUndefined();
      return html;
    },
  });
  await seePage(await fetch(p.origin, { headers }), `Computer ${language}`, POLAR_WORDS[language].old);
});

describe("nobody else gets in", () => {
  test("without the secret, or with another", async () => {
    const p = await pages();
    for (const path of ["/", "/?t=", "/?t=x", "/go", "/?show=paste", "/polar"]) expect((await fetch(p.origin + path)).status, path).toBe(404);
    expect((await fetch(`${p.origin}/`, { method: "POST", headers: { Origin: p.origin }, body: "action=delete" })).status).toBe(404);
  });
  test("under another name, or by another site's form", async () => {
    const p = await pages({ connected: true });
    const status = await new Promise((done) => request({ host: "127.0.0.1", port: p.port, path: `/?t=${p.t}`, headers: { Host: "evil.example" } }, (res) => done(res.statusCode)).end());
    expect(status).toBe(403);
    for (const Origin of ["https://evil.example", "null", "http://localhost:1"]) await p.send({ action: "delete" }, { Origin });
    expect(p.store.get("signIn")).toBeDefined();
    await p.send({ action: "delete" });
    expect(p.store.get("signIn")).toBeUndefined();
  });
  test("coming back from Polar needs no secret, and shows only how it went", async () => {
    const p = await pages();
    const html = await (await fetch(`${p.back}?code=x&state=y`)).text();
    expect(heading(html)).toBe(POLAR_WORDS.en.nothingTitle);
    expect(html).not.toContain(p.t);
    expect(html).not.toContain("<a ");
    expect(p.fake.heard).toEqual([]);
  });
  test("the code and the state leave the address", async () => {
    const p = await pages();
    p.setup.saveKeys(...(Object.values(p.fake.register(p.back)) as [string, string]));
    const back = p.fake.allowAt((await p.get("go")).headers.get("Location")!);
    const res = await fetch(back, { redirect: "manual" });
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("Location")!, back).search).toMatch(/^\?r=[\w-]+$/);
  });
});

test("Polar gets the time zone of the browser's person", async () => {
  const p = await pages();
  p.setup.saveKeys("id", "secret");
  await p.get("go?zone=Asia/Tokyo");
  expect(p.store.get("attempt")?.zone).toBe("Asia/Tokyo");
  await p.get("go?zone=nowhere");
  expect(p.store.get("attempt")?.zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
});

test("the address is taken: said, with what to do, and tried again later", async () => {
  const p = await pages();
  const other = new Connect((await here({ connected: false })).setup, () => undefined, p.port);
  expect(await other.tell(true)).toMatch(/can't open: http:\/\/localhost:\d+ is already in use, probably by such a page that another assistant opened/);
  await p.page.close();
  expect(await other.tell(true)).toMatch(/A page has opened/);
  await other.close();
});
test("opens by itself only when there's something to do", async () => {
  const p = await pages();
  expect(p.opened).toHaveLength(1);
  expect(await p.page.tell(false)).toContain(`${p.origin}/?t=`);
  expect(p.opened).toHaveLength(1);
  await p.page.tell(true);
  expect(p.opened).toHaveLength(2);
});
test("a kind that was left out on purpose opens no page", async () => {
  const opened: boolean[] = [];
  const h = await here({ connected: false });
  await connect(h.setup, h.fake, undefined, { without: ["temperature_measurement:read"] });
  const text = await connectionReport(h.polar, async (needed) => (opened.push(needed), "the address"));
  expect(text).toMatch(/Not allowed: skin temperature(.|\n)*the address/);
  expect(opened).toEqual([false]);
});
test("whoever comes back with an answer to a sign-in from here can go on, and nobody else", async () => {
  const p = await pages();
  p.setup.saveKeys(...(Object.values(p.fake.register(p.back)) as [string, string]));
  const back = p.fake.allowAt((await p.get("go")).headers.get("Location")!, { no: true });
  expect(await (await fetch(back.replace(/state=[^&]+/, "state=x"))).text()).not.toContain(p.t);
  const html = await (await fetch(back)).text();
  const next = /class="go" href="([^"]+)"/.exec(html)![1]!.replaceAll("&#38;", "&");
  expect(heading(await (await fetch(next)).text())).toBe(POLAR_WORDS.en.connectTitle);
});
test("both addresses of this computer answer", async () => {
  const p = await pages();
  for (const host of ["127.0.0.1", "::1"]) {
    const status = await new Promise((done) => request({ host, port: p.port, path: "/", headers: { Host: `localhost:${p.port}` } }, (res) => done(res.statusCode)).on("error", (err) => done((err as { code?: string }).code)).end());
    // A computer without IPv6 has only one
    expect(host === "::1" ? [404, "EADDRNOTAVAIL", "EAFNOSUPPORT"] : [404]).toContain(status);
  }
});
