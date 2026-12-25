/** Signing in at Polar: OAuth with the person's own client. Polar's documentation has no PKCE, so none is sent. */
import type { Client } from "../store.js";
import { AUTHORIZE, SCOPES, TOKEN, USER_AGENT } from "./names.js";
import { NoAnswer, type Send, TOKEN_MS } from "./send.js";

export interface Tokens {
  access: string;
  refresh: string;
  /** When `access` ends */
  ends: number;
  /** From then on it's renewed before it's used: an hour before the end, or a quarter of its life if that's less */
  early: number;
  renewedAt: number;
  /** What the person allowed. Missing when Polar didn't say */
  scopes?: string[];
}

/** `grant`: the code or the sign-in isn't good any more. `client`: the id or secret is wrong. `busy`: asked too often. `unclear`: anything else, so whether it was done isn't known */
export class NoTokens extends Error {
  constructor(
    readonly why: "grant" | "client" | "busy" | "unclear" | "silent",
    readonly wait?: string,
  ) {
    super("No tokens");
  }
}

export const pageOf = (client: Client, back: string, state: string): string =>
  `${AUTHORIZE}?${new URLSearchParams({ response_type: "code", client_id: client.id, redirect_uri: back, scope: Object.values(SCOPES).join(" "), state })}`;

/** Never sent again: a code works once, and using it twice may end what it gave. */
export const exchange = (send: Send, client: Client, code: string, back: string, now: () => number): Promise<Tokens> => ask(send, client, { grant_type: "authorization_code", code, redirect_uri: back }, now);

/** Polar may give a new refresh token or not. Without one the old one stays. */
export const renew = (send: Send, client: Client, refresh: string, now: () => number): Promise<Tokens> => ask(send, client, { grant_type: "refresh_token", refresh_token: refresh }, now, refresh);

async function ask(send: Send, { id, secret }: Client, form: Record<string, string>, now: () => number, before?: string): Promise<Tokens> {
  const headers = { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": USER_AGENT };
  const { status, wait, body } = await send({ method: "POST", url: new URL(TOKEN), headers, body: new URLSearchParams(form).toString(), ms: TOKEN_MS }).catch((err: unknown) => {
    throw err instanceof NoAnswer ? new NoTokens("silent") : new NoTokens("unclear");
  });
  const answer = objectIn(body);
  if (status === 429) throw new NoTokens("busy", wait);
  if (status >= 400 && status < 500) throw new NoTokens(answer["error"] === "invalid_grant" ? "grant" : answer["error"] === "invalid_client" ? "client" : "unclear");
  const { access_token: access, refresh_token: refresh = before, expires_in: seconds, scope } = answer;
  if (status !== 200 || typeof access !== "string" || !access || typeof refresh !== "string" || !refresh) throw new NoTokens("unclear");
  // Docs: 43199. When it isn't said, an hour is safe: renewing too early does no harm
  const life = (Number(seconds) > 0 ? Number(seconds) : 3600) * 1000;
  const at = now();
  return { access, refresh, renewedAt: at, ends: at + life, early: at + life - Math.min(3_600_000, life / 4), ...(typeof scope === "string" && scope.trim() && { scopes: scope.trim().split(/[\s,]+/) }) };
}

function objectIn(body: string): Record<string, unknown> {
  try {
    const found = JSON.parse(body) as unknown;
    return typeof found === "object" && found !== null ? (found as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
