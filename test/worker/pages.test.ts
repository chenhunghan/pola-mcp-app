/** The pages of someone's own server, as fetched: what they say, and whom they keep out. */
import { describe, expect, test } from "vitest";
import { ONE_MOMENT } from "../../src/html.js";
import { Keys } from "../../src/keys.js";
import { POLAR_WORDS } from "../../src/words.js";
import { WORDS } from "../../src/worker/words.js";
import { everyPolarPage, OTHER, ownWords } from "../support/polar-pages.js";
import { CLAUDE, field, heading, pathOf, PIN, server } from "../support/server.js";
import { seePage } from "../support/pages.js";
import { call, until } from "../support/setup.js";

type Server = Awaited<ReturnType<typeof server>>;

describe.each(["en", "fi"] as const)("every page, in %s", (language) => {
  const w = WORDS[language];
  const headers = { "Accept-Language": language === "fi" ? "fi-FI,en;q=0.5" : "en-GB" };
  /** Sees one page: its heading, and everything pages.ts asks of all of them */
  const see = async (res: Response | Promise<Response>, title: string, options: Parameters<typeof seePage>[3] = {}, status = 200) => {
    const html = await seePage(await res, `Server ${language}`, title, options);
    expect({ title: heading(html), status: (await res).status }).toEqual({ title, status });
    expect((await res).headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(OTHER[language].exec(ownWords(html))?.[0]).toBeUndefined();
    return html;
  };

  test("connecting an assistant", async () => {
    const at = await server();
    const get = (path: string) => at.get(path, { headers });
    await at.connectPolar();
    await see(get("/"), w.which);
    for (const [key, name] of [["claude", "Claude"], ["chatgpt", "ChatGPT"]] as const) {
      expect(await see(get(`/?for=${key}`), w.copyAddress)).toContain(`data-copy="${at.origin}/mcp"`);
      await see(get(`/?for=${key}&then=add`), w.addIn(name));
    }
    await see(get("/?for=muse"), w.copyMessage);
    await see(get("/?for=muse&then=add"), w.pasteIn("Muse"));
    await see(get("/?for=other"), w.copyAddress);
    await see(get("/?for=other&then=add"), w.pasteIn(undefined));
    await see(get("/?for=constructor"), w.which);

    await see(get((await at.asking()).page), w.letUse("Claude"));
    await see(get((await at.asking("https://unknown.example/back", "Polar <b>Official</b>")).page), w.letUse("unknown.example"), { words: 50 });
    const own = await see(get((await at.asking("http://127.0.0.1:4000/back", "My app")).page), w.letUse(w.appHere));
    await see(at.send("/authorize", { id: field(own, "id"), pin: "wrong" }, headers), w.letUse(w.appHere), { words: 50 }, 400);
    const done = await see(at.send("/authorize", { id: field(own, "id"), pin: PIN }, headers), w.connected);
    expect(done).toContain(`http-equiv="refresh" content="0;url=http://127.0.0.1:4000/back?code=`);
    await see(at.send("/authorize", { id: field(own, "id"), pin: PIN }, headers), w.tooOld, {}, 400);
    await see(get("/no"), w.notConnected);
    await see(get("/authorize?client_id=none"), w.incomplete, {}, 400);
  });

  test("the settings", async () => {
    const at = await server({ bindings: { UPDATES_OFF: "someone/their-copy#main" } });
    const get = (path: string) => at.get(path, { headers });
    const send = (path: string, form: Record<string, string>) => at.send(path, form, headers);
    await see(get("/settings"), w.enterPin);
    await see(send("/settings", { pin: "0000", to: "/settings" }), w.enterPin, {}, 400);
    await at.open();
    await see(get("/settings"), w.settings);
    await see(get("/settings?show=assistants"), w.nobodyCan);
    await at.connect(CLAUDE);
    await at.connect("https://unknown.example/back", "Something");
    const all = await see(get("/settings?show=assistants"), w.whoCan);
    const idOf = (name: string) => new RegExp(`show=assistants&#38;app=([^"]+)"><span>${name}<`).exec(all)?.[1] ?? "";
    const [claude, unknown] = [idOf("Claude"), idOf("Something")];
    await see(get(`/settings?show=assistants&app=${claude}`), w.disconnectWho("Claude"));
    expect(await see(get(`/settings?show=assistants&app=${unknown}`), w.disconnectWho("Something"))).toContain("unknown.example");
    await see(send("/settings", { action: "disconnect", app: claude }), w.disconnected("Claude"));
    const updates = await see(get("/settings?show=updates"), w.updatesTitle);
    const github = new URL(/href="(https:\/\/github\.com\/[^"]+)"/.exec(updates)![1]!.replaceAll("&#38;", "&"));
    expect(github.pathname).toBe("/someone/their-copy/new/main");
    expect(github.searchParams.get("filename")).toBe(".github/workflows/update-pola-mcp-app.yml");
    await see(send("/settings", { action: "close" }), w.settingsClosed);
    await see(get("/settings"), w.enterPin);
  });

  test("Polar", async () => {
    const at = await server();
    await see(at.get("/polar", { headers }), w.enterPin);
    await at.send("/settings", { pin: PIN, to: "/polar" });
    await everyPolarPage({
      fake: at.fake,
      language,
      back: `${at.origin}/polar/back`,
      see,
      get: (path) => at.get(`/polar${path.startsWith("?") || !path ? path : `/${path}`}`, { headers }),
      send: (form) => at.send("/polar", form, headers),
      returns: async (address) => {
        const res = await at.get(pathOf(address), { headers });
        return res.status === 303 ? at.get(res.headers.get("Location")!, { headers }) : res;
      },
    });
    // From Polar's page a browser brings no cookie: this page sends it on, with it
    at.cookies.clear();
    const moment = await see(at.get("/polar/back?code=1&state=2", { headers }), ONE_MOMENT[language]);
    expect(moment).toContain(`http-equiv="refresh" content="0;url=/polar/back?code=1&#38;state=2&#38;again=1"`);
    await see(at.get("/polar/back?code=1&state=2&again=1", { headers }), w.enterPin);
  });

  test("a server that isn't ready says what to do", async () => {
    const no = await server({ bindings: { OWNER_PIN: "" } });
    await see(no.get("/", { headers }), w.pinFirst, { technical: true }, 503);
    await see(no.send("/settings", { pin: "", to: "/settings" }, headers), w.enterPin, {}, 400);
    const short = await server({ bindings: { OWNER_PIN: "246" } });
    await see(short.get("/", { headers }), w.pinTooShort, { technical: true }, 503);
    const easy = await server({ bindings: { OWNER_PIN: "1234" } });
    await see(easy.get("/", { headers }), w.pinTooEasy, { technical: true }, 503);
    expect((await easy.send("/settings", { pin: "1234", to: "/settings" })).status).toBe(400);
  });
});

describe("Polar is connected only by the owner", () => {
  const w = POLAR_WORDS.en;
  const title = async (res: Response | Promise<Response>) => heading(await (await res).text());
  const state = async (at: Server) => /<small>([^<]*)<\/small>/.exec(await (await at.get("/settings")).text())?.[1];

  test("without the PIN there's nothing to see, to start or to finish", async () => {
    const at = await server();
    await at.hasKey();
    const back = pathOf(at.fake.allowAt(await at.starts()));
    at.cookies.clear();
    for (const res of [at.get("/polar"), at.get("/polar?show=paste"), at.get("/polar/go"), at.get(`${back}&again=1`), ...["disconnect", "delete"].map((action) => at.send("/polar", { action })), at.send("/polar", { action: "keys", id: "a", secret: "b" })]) expect(await title(res)).toBe("Enter your PIN");
    // Neither does what Polar's page sent, before the PIN
    expect(await title(at.get(back))).toBe("One moment…");
    expect(at.fake.heard).toEqual([]);
    // The owner's own browser, whose settings have closed: the PIN, and it goes on where it was
    const html = await (await at.get(`${back}&again=1`)).text();
    const res = await at.send("/settings", { pin: PIN, to: field(html, "to").replaceAll("&#38;", "&") });
    expect(res.headers.get("Location")).toBe(`${back}&again=1`);
    expect(await title(at.comesBack(`${at.origin}${back}&again=1`))).toBe(w.doneTitle);
  });

  test("the code and the state leave the address, and appear in no page after that", async () => {
    const at = await server();
    await at.hasKey();
    const back = new URL(at.fake.allowAt(await at.starts()));
    const res = await at.get(pathOf(back.href));
    expect([res.status, res.headers.get("Location")]).toEqual([303, expect.stringMatching(/^\/polar\/back\?r=[\w-]+$/)]);
    const html = await (await at.get(res.headers.get("Location")!)).text();
    for (const name of ["code", "state"]) expect(html).not.toContain(back.searchParams.get(name)!);
  });

  test("somebody else's sign-in isn't taken, and doesn't spoil the one that's open", async () => {
    const at = await server();
    await at.hasKey();
    const mine = at.fake.allowAt(await at.starts());
    const state_ = new URL(mine).searchParams.get("state")!;
    for (const query of ["code=theirs&state=theirs", "code=theirs", "", `code=theirs&state=${state_.slice(0, -1)}`, `code=theirs&state=x&state=${state_}`]) expect(await title(at.get(`/polar/back?${query}`)), query).toBe(w.nothingTitle);
    expect(at.fake.heard).toEqual([]);
    expect(await state(at)).toBe("Not connected");
    expect(await title(at.comesBack(mine))).toBe(w.doneTitle);
    expect(await state(at)).toBe("Connected");
  });

  test("other sites can't press the buttons", async () => {
    const at = await server();
    await at.connectPolar();
    const theirs: Record<string, string>[] = [{ Origin: "https://evil.example" }, { Origin: "null" }, { Origin: "https://evil.example", "Sec-Fetch-Site": "same-origin" }];
    for (const headers of theirs) {
      for (const action of ["delete", "disconnect", "keys"]) expect((await at.send("/polar", { action, id: "a", secret: "b" }, headers)).status).toBe(403);
      expect((await at.send("/settings", { action: "close" }, headers)).status).toBe(403);
      expect((await at.send("/settings", { pin: PIN, to: "/settings" }, headers)).status).toBe(403);
    }
    // A link of theirs changes nothing either
    for (const query of ["action=delete", "show=delete", "action=disconnect"]) await at.get(`/polar?${query}`);
    expect(await state(at)).toBe("Connected");
    // And the cookie isn't theirs to use: never sent along, never read by a script
    const cookie = (await at.open()).headers.get("Set-Cookie")!;
    expect(cookie).toMatch(/^__Host-settings=.+; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=(900|899)$/);
  });

  test("an answer that comes several times is used once", async () => {
    const at = await server();
    await at.hasKey();
    const back = at.fake.allowAt(await at.starts());
    const pages = await Promise.all([1, 2, 3].map(() => at.comesBack(back)));
    for (const p of [...pages, await at.comesBack(back)]) expect(await title(p)).toBe(w.doneTitle);
    expect(at.fake.asks(/^\/oauth\/token$/)).toHaveLength(1);
  });

  test("the first page leads to whatever comes next", async () => {
    const at = await server();
    expect((await at.get("/")).headers.get("Location")).toBe("/polar");
    const done = await (await at.connectPolar()).text();
    expect(done).toContain(`href="/">${w.connectOne}`);
    expect(await title(at.get("/"))).toBe(WORDS.en.which);
    await at.connect();
    expect(await (await at.connectPolar()).text()).not.toContain(w.connectOne);
    await at.send("/polar", { action: "delete" });
    expect((await at.get("/")).headers.get("Location")).toBe("/polar");
    expect(await call(await at.assistant(), "watch_sleep")).toContain("isn't connected");
  });
});

describe("the PIN", () => {
  test("five wrong ones close the door for 15 minutes, for that address and not for others", async () => {
    const at = await server();
    const error = async (pin: string) => /role="alert">([^<]+)/.exec(await (await at.send("/settings", { pin, to: "/settings" })).text())?.[1];
    for (let i = 0; i < 4; i++) expect(await error("0000")).toContain("isn&#39;t right");
    expect(await error("0000")).toContain("in 15 minutes");
    expect(await error(PIN)).toContain("in 15 minutes");
    expect((await at.send("/settings", { pin: PIN, to: "/settings" }, { "CF-Connecting-IP": "192.0.2.1" })).status).toBe(303);
    // The same for connecting an assistant
    const html = await (await at.get((await at.asking()).page)).text();
    expect((await at.send("/authorize", { id: field(html, "id"), pin: PIN })).status).toBe(400);
  });

  test("the settings close 15 minutes after their last use, or two hours after the PIN, also for a browser that keeps the cookie", async () => {
    const at = await server();
    // The server's own key, as it made it
    const namespace = await at.mf.getDurableObjectNamespace("OWN");
    const keys = new Keys(await (namespace.get(namespace.idFromName("keyring")) as unknown as { madeKey(): Promise<string> }).madeKey());
    const [minute, now] = [60_000, Date.now()];
    /** The page that comes, and for how many minutes from now it stays open after that */
    const then = async (until: number, last: number) => {
      at.cookies.set("__Host-settings", keys.sign("settings", { round: 0, pin: keys.fingerprint(PIN), until, last }));
      const title = heading(await (await at.get("/settings")).text());
      return [title, Math.round((keys.verify<{ until: number }>("settings", at.cookies.get("__Host-settings")!)!.until - now) / minute)];
    };
    expect(await then(now + minute, now + 60 * minute)).toEqual([WORDS.en.settings, 15]);
    expect(await then(now + minute, now + 5 * minute)).toEqual([WORDS.en.settings, 5]);
    expect((await then(now - 1, now + 60 * minute))[0]).toBe(WORDS.en.enterPin);
  });

  test("a new PIN closes settings that were open with the old one", async () => {
    const at = await server();
    await at.open();
    expect(heading(await (await at.get("/settings")).text())).toBe("Settings");
    const same = await server({ bindings: { OWNER_PIN: "1357" }, folder: at.folder });
    for (const [name, value] of at.cookies) same.cookies.set(name, value);
    expect(heading(await (await same.get("/settings")).text())).toBe("Enter your PIN");
  });

  test("closing the settings closes them in every browser", async () => {
    const at = await server();
    await at.open();
    const elsewhere = new Map(at.cookies);
    await at.send("/settings", { action: "close" });
    for (const [name, value] of elsewhere) at.cookies.set(name, value);
    expect(heading(await (await at.get("/settings")).text())).toBe("Enter your PIN");
  });

  test("nor does a page that was on its way when they were closed open them again", async () => {
    const at = await server();
    await at.hasKey();
    const go = at.fake.hold(/token/);
    const page = at.get(pathOf(at.fake.allowAt(await at.starts())));
    await until("Polar to be asked", () => at.fake.asks(/token/).length > 0);
    // In another browser
    const post = (form: Record<string, string>, cookie = "") => fetch(`${at.origin}/settings`, { method: "POST", redirect: "manual", headers: { Origin: at.origin, Cookie: cookie, "Accept-Language": "en" }, body: new URLSearchParams(form) });
    const cookie = (await post({ pin: PIN, to: "/settings" })).headers.getSetCookie()[0]!.split(";")[0]!;
    expect(heading(await (await post({ action: "close" }, cookie)).text())).toBe(WORDS.en.settingsClosed);
    go();
    await page;
    expect(heading(await (await at.get("/settings")).text())).toBe("Enter your PIN");
  });

  test("leads only to a page of this server", async () => {
    const at = await server();
    for (const to of ["https://evil.example/", "//evil.example/polar", "/polar/../x", "/polar\\@evil.example", "/settings\r\nX: 1", "/authorize", "/polar/back/x"]) {
      expect((await at.send("/settings", { pin: PIN, to })).headers.get("Location")).toBe("/settings");
    }
    expect((await at.send("/settings", { pin: PIN, to: "/polar?show=paste" })).headers.get("Location")).toBe("/polar?show=paste");
  });
});
