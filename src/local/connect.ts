/**
 * The pages (pages.ts) on a person's own computer: at an address that only this
 * computer reaches, with a secret in it that only this program and the browser
 * it opened know. Polar sends the browser back without that: the `state` lets it in.
 */
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { languageOf, page } from "../html.js";
import { randomId, same } from "../keys.js";
import { polarPages } from "../pages.js";
import { BACK_PATH } from "../polar/names.js";
import type { Setup } from "../setup.js";
import { Tell } from "../tell.js";
import { POLAR_WORDS } from "../words.js";
import { type Ask, serve, type Web } from "./web.js";

/**
 * Always the same one: Polar compares the address to come back to exactly.
 * Below 32768: from there on, Linux gives ports to programs that connect somewhere.
 */
export const PORT = 27318;
const MINUTE = 60_000;
/** Getting a key takes a while. As long after each use of the pages */
const OPEN_MS = 60 * MINUTE;
/** When nothing has to be done there. Another assistant's program may need the address */
const SHORT_MS = 10 * MINUTE;

/** Shows an address in the person's usual browser. */
export function openInBrowser(url: string): void {
  const [command = "", ...args] = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url] : ["xdg-open", url];
  spawn(command, args, { stdio: "ignore", detached: true })
    // The answer names the address too, for when this doesn't work
    .once("error", () => undefined)
    .unref();
}

export class Connect {
  private web: Web | undefined;
  private starting: Promise<Web> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private secret = "";
  private readonly origin: string;

  constructor(
    private setup: Setup,
    private open: (url: string) => void = openInBrowser,
    private port = PORT,
  ) {
    this.origin = `http://localhost:${port}`;
  }

  /** For an assistant's answer. `needed`: there's something for the person to do, so the page opens by itself */
  tell = async (needed: boolean): Promise<string> => {
    try {
      const url = await this.start(needed);
      return needed ? `A page has opened in the person's browser. They do it there, and it says when it's done. If no page opened, they can open this address on this computer: ${url}` : `To change or end the connection, the person can open this address on this computer in the next 10 minutes: ${url}`;
    } catch (err) {
      if (err instanceof Tell) return err.message;
      throw err;
    }
  };

  /** Says the address of the first page. Doesn't wait for the person. */
  async start(show = true): Promise<string> {
    this.web ??= await (this.starting ??= serve(this.port, (ask) => this.page(ask)).finally(() => (this.starting = undefined)));
    this.secret ||= randomId();
    this.stay(show ? OPEN_MS : SHORT_MS);
    const url = `${this.origin}/?t=${this.secret}`;
    if (show) this.open(url);
    return url;
  }
  /** Closes the pages when nobody has used them for so long. */
  private stay(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.shut(), ms).unref();
  }
  private shut(): void {
    clearTimeout(this.timer);
    this.web?.close();
    this.web = undefined;
    this.secret = "";
  }

  /** Waits for what the person does there: connects Polar, or ends it. Undefined when the pages have closed before. */
  async ended(): Promise<"connected" | "disconnected" | "deleted" | undefined> {
    const { store } = this.setup;
    const [signIn, keys] = [store.get("signIn")?.n, store.get("keys")];
    for (; this.web; await delay(300)) {
      const now = store.get("signIn")?.n;
      if (now && now !== signIn) return "connected";
      if (now) continue;
      if (keys && !store.get("keys")) return "deleted";
      // When Polar has ended it, the person is still here to connect again
      if (signIn && !store.get("ended")) return "disconnected";
    }
    return undefined;
  }

  async close(): Promise<void> {
    await this.setup.idle();
    this.shut();
  }

  private async page({ url, headers, form }: Ask): Promise<Response> {
    const language = languageOf(headers["accept-language"] ?? null);
    const { pathname, searchParams } = url;
    const inside = this.secret !== "" && same(searchParams.get("t") ?? "", this.secret);
    if (!inside && pathname !== BACK_PATH) {
      const w = POLAR_WORDS[language];
      return page({ language, title: w.old, status: 404, body: `<p>${w.oldMore}</p>` });
    }
    const before = this.setup.store.get("signIn")?.n;
    const answer = await polarPages(this.setup, {
      path: pathname === BACK_PATH ? "back" : pathname.slice(1),
      query: searchParams,
      form: inside ? form : undefined,
      language,
      to: (path, query = {}) => `${this.origin}${path === "back" ? BACK_PATH : `/${path}`}?${new URLSearchParams({ ...query, ...(path !== "back" && { t: this.secret }) })}`,
      back: this.origin + BACK_PATH,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      inside,
    });
    // Whoever only guesses addresses doesn't keep them open
    const now = this.setup.store.get("signIn")?.n;
    if (now && now !== before) this.stay(SHORT_MS);
    else if (inside) this.stay(OPEN_MS);
    return answer;
  }
}
