/** Where it runs: on a person's own computer (files.ts), or in their own Cloudflare account (worker/). Everything else is the same. */
import type { Send } from "./polar/send.js";

export interface Place {
  /** What the answers call it */
  here: string;
  send: Send;
  /** Waits until nothing else renews the sign-in, runs, and lets go. */
  alone<T>(run: () => Promise<T>): Promise<T>;
}
