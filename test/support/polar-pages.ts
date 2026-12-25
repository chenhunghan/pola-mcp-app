/** Every page about Polar, once: on Cloudflare and on a person's own computer, which show the same ones. */
import { expect } from "vitest";
import type { Language } from "../../src/html.js";
import { BASIC, scopesOf } from "../../src/polar/names.js";
import { POLAR_WORDS } from "../../src/words.js";
import type { FakePolar } from "../emulator/polar.js";
import type { seePage } from "./pages.js";

type See = (res: Response | Promise<Response>, title: string, options?: Parameters<typeof seePage>[3], status?: number) => Promise<string>;

export async function everyPolarPage(o: {
  fake: FakePolar;
  language: Language;
  back: string;
  see: See;
  get: (path: string) => Promise<Response>;
  send: (form: Record<string, string>) => Promise<Response>;
  /** Comes back from Polar, up to the page that stays */
  returns: (address: string) => Promise<Response>;
}): Promise<void> {
  const { fake, see, get, send } = o;
  const w = POLAR_WORDS[o.language];
  // The names on Polar's own form are its own
  const named = { technical: true };
  const key = await see(get(""), w.keyTitle, { ...named, words: 60 });
  expect(key).toContain("show=you");
  // What Polar's form asks for, in its order. No company is needed
  const you = await see(get("?show=you"), w.youTitle, named);
  for (const text of [w.yourName, w.yourAddress, w.no, w.agree]) expect(you).toContain(`<dd>${text}</dd>`);
  expect(you).toContain("show=app");
  const app = await see(get("?show=app"), w.appTitle, named);
  for (const text of ["Reads my own Polar data for my own AI assistant.", o.back]) expect(app).toContain(`data-copy="${text}"`);
  for (const text of [w.yourEmail, w.empty]) expect(app).toContain(`<dd>${text}</dd>`);
  expect(app).toContain("show=paste");
  // Polar takes a name only once
  const name = (html: string) => /data-copy="(My assistant \d{6})"/.exec(html)?.[1];
  expect(name(app)).toBeDefined();
  expect(name(await (await get("?show=app")).text())).not.toBe(name(app));
  expect(await see(get("?show=have"), w.haveOne, named)).toContain(o.back);
  // Without a key there's nothing to go on with
  await see(get("?show=connect"), w.keyTitle, { ...named, words: 60 });
  expect((await get("go")).status).toBe(303);
  await see(get("?show=paste"), w.pasteTitle, named);
  const wrong = await see(send({ action: "keys", id: "with a space", secret: "do-not-show" }), w.pasteTitle, { ...named, words: 50 }, 400);
  expect(wrong).not.toContain("do-not-show");

  const { id, secret } = fake.register(o.back);
  const saved = await send({ action: "keys", id, secret });
  expect([saved.status, saved.headers.get("Location")]).toEqual([303, expect.stringContaining("show=connect")]);
  const connect = await see(get(""), w.connectTitle, { words: 70 });
  expect(connect).not.toContain(secret);
  const help = await see(get("?show=error"), w.polarError, named);
  // Polar may only show an error itself when a key allows less, and never send the person back
  for (const text of [o.back, "basic=1"]) expect(help).toContain(text);

  const starts = async () => (await get("go")).headers.get("Location")!;
  await see(o.returns(fake.allowAt(await starts(), { no: true })), w.noTitle);
  // A key from before the newer kinds: Polar refuses all of it, and the person goes on with the rest
  fake.apps.get(id)!.scopes = scopesOf(BASIC);
  const less = await see(o.returns(fake.allowAt(await starts())), w.scopeTitle, {}, 409);
  expect(less).toMatch(/class="go" href="[^"]*basic=1/);
  const basic = async () => (await get("go?basic=1")).headers.get("Location")!;
  const without = await see(o.returns(fake.allowAt(await basic())), w.doneTitle);
  expect(without).toContain(w.notInKey(`${w.kinds.diary}, ${w.kinds.beats}, ${w.kinds.wearing}${w.andMore}`));
  await see(get(""), w.doneTitle, { words: 50 });
  // One that allows even less: there's nothing smaller to ask for
  fake.apps.get(id)!.scopes = ["sleep:read"];
  expect(await see(o.returns(fake.allowAt(await basic())), w.scopeTitle, {}, 409)).not.toContain("basic=1");
  fake.apps.get(id)!.scopes = undefined;
  expect(await see(o.returns(fake.allowAt(await starts(), { error: "server_error" })), w.failedTitle, {}, 409)).toContain("basic=1");
  const late = new URL(fake.allowAt(await starts()));
  late.searchParams.set("code", "another");
  await see(o.returns(late.href), w.lateTitle, {}, 409);
  fake.apps.get(id)!.secret = "changed";
  await see(o.returns(fake.allowAt(await starts())), w.keysTitle, named, 409);
  fake.apps.get(id)!.secret = secret;
  fake.instead = () => "hang up";
  await see(o.returns(fake.allowAt(await starts())), w.silentTitle, {}, 502);
  fake.instead = () => undefined;
  const during = fake.allowAt(await starts());
  fake.instead = async () => void (await send({ action: "keys", id, secret }));
  // The new key has ended the attempt, so there's nothing to show of it
  await see(o.returns(during), w.nothingTitle, {}, 409);
  fake.instead = () => undefined;

  const back = fake.allowAt(await starts(), { without: ["sleep:read", "tests:read"] });
  const done = await see(o.returns(back), w.doneTitle);
  expect(done).toContain(w.notAllowed(`${w.kinds.sleep}, ${w.kinds.tests}`).replace("'", "&#39;"));
  for (const hidden of [secret, new URL(back).searchParams.get("code")!, new URL(back).searchParams.get("state")!]) expect(done).not.toContain(hidden);
  // The same address again only says it again
  await see(o.returns(back), w.doneTitle);
  await see(o.returns(back.replace(/state=[^&]+/, "state=another")), w.nothingTitle, {}, 409);

  await see(get(""), w.doneTitle, { words: 50 });
  await see(get("?show=disconnect"), w.disconnectTitle);
  await see(send({ action: "disconnect" }), w.disconnected);
  await see(get(""), w.connectTitle, { words: 70 });
  fake.instead = () => ({ status: 429, headers: { "Retry-After": "600" } });
  await see(o.returns(fake.allowAt(await starts())), w.busyTitle, {}, 429);
  fake.instead = () => undefined;
  await see(get("go"), w.busyTitle, {}, 429);
  await see(get("?show=delete"), w.deleteTitle);
  await see(send({ action: "delete" }), w.deleted, { ...named, words: 50 });
  await see(get(""), w.keyTitle, { ...named, words: 60 });
}

/** Words of the other language, which a page that isn't all translated would have */
export const OTHER: Record<Language, RegExp> = { en: /\b(ja|sivu|avain|yhdist\w+|sinun|tämä|Polarin)\b/i, fi: /\b(the|your|you|this|page|again|and)\b/i };
/** What we say ourselves: without other apps' buttons, and texts to copy */
export const ownWords = (html: string): string =>
  html
    .replace(/<head>[\s\S]*?<\/head>|<script>[\s\S]*?<\/script>|<b>[\s\S]*?<\/b>|<dl class="rows">[\s\S]*?<\/dl>|<p class="say">https?:[\s\S]*?<\/p>|<p class="say">Connect my[\s\S]*?<\/p>/g, " ")
    .replace(/<[^>]+>/g, " ");
