/**
 * The pages where the person gets a key, connects Polar, and ends it again. The
 * same ones on a person's own computer and on Cloudflare: only who may open them
 * differs (local/, worker/settings.ts).
 */
import { isZone, localOf } from "./days.js";
import { copyRows, escapeHtml, goOut, goWithZone, keyFields, type Language, page, type PageOptions, pick, sayRows, TICK } from "./html.js";
import { ADMIN, type Allowed, type Kind, kindsThat } from "./polar/names.js";
import type { Setup } from "./setup.js";
import type { Outcome } from "./store.js";
import { CLIENT, FIELDS, POLAR_WORDS } from "./words.js";

export interface Ask {
  /** Below these pages' own address: "", "go" or "back" */
  path: string;
  query: URLSearchParams;
  /** A form that came from one of these pages */
  form: URLSearchParams | undefined;
  language: Language;
  /** The address of one of these pages */
  to: (path: string, query?: Record<string, string>) => string;
  /** Where Polar sends people back to */
  back: string;
  /** Where the person seems to be, for a browser that doesn't tell */
  zone: string | undefined;
  /** False for whoever only comes back from Polar. With the answer to a sign-in that was begun here they see how it went and can go on; without it, nothing else */
  inside: boolean;
  /** Where to go from here, when there's more than these pages. `assistants`: when none is connected yet */
  home?: { settings: string; assistants: string | undefined; deletedMore: string };
}

const go = (href: string, text: string): string => `<a class="go" href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
const quiet = (href: string, text: string): string => `<a class="quiet" href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
const end = (...parts: string[]): string => `<div class="end">${parts.join("")}</div>`;
const warn = (text: string): string => `<p class="warn">${escapeHtml(text)}</p>`;

export async function polarPages(setup: Setup, ask: Ask): Promise<Response> {
  const { store } = setup;
  const w = POLAR_WORDS[ask.language];
  const server = ask.home !== undefined;
  const show = (o: Omit<PageOptions, "language">): Response => page({ language: ask.language, ...o });
  const at = (name: string): string => ask.to("", { show: name });
  const to = (address: string): Response => new Response(null, { status: 303, headers: { Location: address, "Cache-Control": "no-store" } });
  const press = (action: string, label: string): string => `<form method="post" action="${escapeHtml(ask.to(""))}"><input type="hidden" name="action" value="${action}"><button class="go">${escapeHtml(label)}</button></form>`;
  const settings = ask.home ? quiet(ask.home.settings, w.back) : "";
  const address = copyRows(w, [[FIELDS.back, ask.back]]);

  const key = () => show({ title: w.keyTitle, script: true, body: `<p>${w.keyWhat}</p><p>${w.keyHow}</p>${end(goOut(ADMIN, w.openPolar, at("you")), quiet(at("have"), w.haveOne))}` });
  // The two halves of Polar's form, for beside it
  const you = () =>
    show({
      title: w.youTitle,
      body: `<p>${w.youWhat}</p>${sayRows([[FIELDS.organization, w.yourName], [FIELDS.address, w.yourAddress], [FIELDS.behalf, w.no], [FIELDS.agreement, w.agree]])}${end(go(at("app"), w.next), quiet(at("key"), w.back))}`,
    });
  const app = () =>
    show({
      title: w.appTitle,
      script: true,
      body: `<p>${w.appWhat}</p>${copyRows(w, [[FIELDS.name, CLIENT.name()], [FIELDS.description, CLIENT.description], [FIELDS.back, ask.back]])}${sayRows([[FIELDS.email, w.yourEmail], [FIELDS.website, w.empty]])}<p>${w.keyAll}</p>${end(go(at("paste"), w.haveIt), quiet(at("you"), w.back))}`,
    });
  const have = () => show({ title: w.haveOne, script: true, body: `<p>${w.haveOneMore}</p>${address}${end(goOut(ADMIN, w.openPolar, at("paste")), quiet(at("paste"), w.next), quiet(at("key"), w.back))}` });
  const paste = (error?: string) =>
    show({
      title: w.pasteTitle,
      ...(error && { error, status: 400 }),
      body: `<p>${w.pasteWhat(server)}</p><form method="post" action="${escapeHtml(at("paste"))}"><input type="hidden" name="action" value="keys">${keyFields(FIELDS.id, FIELDS.secret, error !== undefined)}${end(`<button class="go">${w.next}</button>`, quiet(at("app"), w.back))}</form>`,
    });
  const connect = () =>
    show({
      title: w.connectTitle,
      script: true,
      body: `${store.get("ended") ? warn(w.endedBefore) : ""}<p>${w.connectWhat}</p><p>${w.connectKept}</p>${end(goWithZone(ask.to("go"), w.goOn), quiet(at("error"), w.polarError), quiet(at("paste"), w.newKey))}`,
    });
  const basics = () => ask.to("go", { basic: "1" });
  const errorHelp = () => show({ title: w.polarError, script: true, body: `<p>${w.addressErrorMore}</p>${address}${end(goOut(ADMIN, w.openPolar, at("connect")), quiet(basics(), w.stillError), quiet(at("connect"), w.back))}` });

  const waiting = () => {
    const until = store.pausedUntil;
    return show({ title: w.busyTitle, status: 429, body: `<p>${until ? w.busyMore(localOf(until, zone()).clock) : w.trouble}</p>${end(go(at("connect"), w.tryAgain))}` });
  };
  const named = (kinds: Kind[]) => `${kinds.slice(0, 3).map((kind) => w.kinds[kind]).join(", ")}${kinds.length > 3 ? w.andMore : ""}`;
  const left = () => {
    const signIn: Allowed = store.get("signIn") ?? {};
    const [refused, unasked] = [kindsThat(signIn, "refused"), kindsThat(signIn, "not asked")];
    return `${refused.length ? warn(w.notAllowed(named(refused))) : ""}${unasked.length ? `<p>${escapeHtml((signIn.asked ? w.notInKey : w.notYet)(named(unasked)))}</p>` : ""}`;
  };
  const ended = (how: Outcome): Response => {
    const again = (title: string, more: string, status: number, href = at("connect"), label = w.tryAgain) => show({ title, status, body: `<p>${more}</p>${end(go(href, label))}` });
    switch (how) {
      case "done":
        // A page that's opened again later may be about a sign-in that has ended
        if (!store.get("signIn")) return nothing();
        return show({
          title: w.doneTitle,
          above: TICK,
          body: ask.home?.assistants ? `${left()}<p>${w.doneNext}</p>${end(go(ask.home.assistants, w.connectOne))}` : `${left()}<p>${w.doneAsk}</p><p class="say">${w.example}</p>${server ? end(settings) : `<p>${w.close}</p>`}`,
        });
      case "no":
        return again(w.noTitle, w.noMore, 200);
      case "keys":
        return again(w.keysTitle, w.keysMore, 409, at("paste"), w.enterAgain);
      case "late":
        return again(w.lateTitle, w.lateMore, 409);
      case "scope":
        if (!setup.couldAskLess) return again(w.scopeTitle, w.scopeMore, 409);
        return show({ title: w.scopeTitle, status: 409, script: true, body: `<p>${w.scopeLess}</p>${end(goWithZone(basics(), w.goBasics), quiet(at("connect"), w.allowedAll))}` });
      case "silent":
        return again(w.silentTitle, w.silentMore, 502);
      case "busy":
        return waiting();
      case "failed":
        return show({ title: w.failedTitle, status: 409, body: `<p>${w.failedMore}</p>${end(go(at("connect"), w.tryAgain), setup.couldAskLess ? quiet(basics(), w.goBasics) : "")}` });
    }
  };
  const nothing = () => show({ title: w.nothingTitle, status: 409, body: `<p>${w.nothingMore}${ask.inside ? "" : ` ${w.oldMore}`}</p>${ask.inside ? end(go(ask.to(""), w.next)) : ""}` });

  const zone = () => {
    const wanted = [ask.query.get("zone"), store.get("zone"), ask.zone].find((z) => z && isZone(z));
    return wanted || "UTC";
  };
  const state = () => {
    const signIn = store.get("signIn");
    if (!signIn) return connect();
    const day = new Intl.DateTimeFormat(ask.language === "en" ? "en-GB" : "fi", { dateStyle: "long", timeZone: zone() }).format(signIn.since);
    return show({
      title: w.doneTitle,
      body: `<p>${w.since(day)}</p>${signIn.refused ? warn(w.refused) : left()}<div class="fields">${pick(w.again, undefined, at("connect"))}${pick(w.newKey, undefined, at("paste"))}${pick(w.disconnect, undefined, at("disconnect"))}${pick(w.delete, undefined, at("delete"))}</div>${settings && end(settings)}`,
    });
  };
  const sure = (title: string, why: string, action: string, label: string) => show({ title, body: `<p>${why}</p>${end(press(action, label), quiet(ask.to(""), w.keep))}` });
  const gone = (title: string, more = "") => show({ title, above: TICK, body: `<p>${w.alsoThere}</p>${more && `<p>${more}</p>`}${end(go(ask.home?.settings ?? ask.to(""), w.back))}` });

  try {
    if (ask.path === "back") {
      const shown = ask.query.get("r");
      if (shown !== null) {
        const how = setup.result(shown);
        return how ? ended(how) : nothing();
      }
      const made = await setup.finish(ask.query);
      // So that the code leaves the address
      return made ? to(ask.to("back", { r: made })) : nothing();
    }
    if (!ask.inside) return nothing();
    if (ask.path === "go") {
      if (store.pausedUntil) return waiting();
      const address = setup.start(ask.back, zone(), ask.query.has("basic"));
      return address ? new Response(null, { status: 302, headers: { Location: address, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } }) : to(at("key"));
    }
    if (ask.path !== "") return new Response("Not found", { status: 404 });

    switch (ask.form?.get("action")) {
      case "keys":
        return setup.saveKeys(ask.form.get("id") ?? "", ask.form.get("secret") ?? "") ? to(at("connect")) : paste(w.notAKey);
      case "disconnect":
        store.disconnect();
        return gone(w.disconnected);
      case "delete":
        store.forget();
        return gone(w.deleted, ask.home?.deletedMore);
    }
    const wanted = ask.query.get("show");
    if (wanted === "key") return key();
    if (wanted === "you") return you();
    if (wanted === "app") return app();
    if (wanted === "have") return have();
    if (wanted === "paste") return paste();
    if (!store.get("keys") && !store.get("signIn")) return key();
    switch (wanted) {
      case "connect":
        return store.get("keys") ? connect() : key();
      case "error":
        return errorHelp();
      case "disconnect":
        return sure(w.disconnectTitle, w.disconnectWhy, "disconnect", w.disconnect);
      case "delete":
        return sure(w.deleteTitle, w.deleteWhy(server), "delete", w.delete);
    }
    return state();
  } catch {
    // Its message could hold anything: only our own words are shown
    return show({ title: w.troubleTitle, status: 500, body: `<p>${w.trouble}</p>${ask.inside ? end(go(ask.to(""), w.back)) : ""}` });
  }
}
