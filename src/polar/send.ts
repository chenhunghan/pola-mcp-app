/** One request to Polar, sent once: by http.ts on a computer, by worker/fetch-once.ts on Cloudflare. */
export interface Request {
  method: "GET" | "POST";
  url: URL;
  headers: Record<string, string>;
  body?: string;
  /** For the whole answer, its body too */
  ms: number;
  /** How many bytes the answer may have. MOST_BYTES when it isn't said */
  most?: number;
}
export interface Answer {
  status: number;
  /** When Polar says that it may be asked again (waitOf) */
  wait: string | undefined;
  body: string;
}
export type Send = (request: Request) => Promise<Answer>;

const numbers = (value: string | undefined): number[] => (value ?? "").split(",").map((n) => (n.trim() ? Number(n) : NaN));
/**
 * "Retry-After", or v3's "RateLimit-Reset". That one has two parts, in seconds:
 * for the short limit and for the day's. The one that ran out counts, and the
 * short one when that can't be told.
 */
export function waitOf(header: (name: string) => string | undefined): string | undefined {
  const after = header("retry-after");
  if (after) return after;
  const [resets, usage, limits] = [numbers(header("ratelimit-reset")), numbers(header("ratelimit-usage")), numbers(header("ratelimit-limit"))];
  const out = resets.filter((_, i) => (usage[i] ?? NaN) >= (limits[i] ?? NaN));
  const wait = out.length ? Math.max(...out) : resets[0];
  return Number.isFinite(wait) ? String(wait) : undefined;
}

/** Nobody knows whether the request arrived. */
export class NoAnswer extends Error {
  constructor() {
    super("No answer");
  }
}

export const DATA_MS = 20_000;
/** Longer: a token that's changed at Polar and never gets here is lost */
export const TOKEN_MS = 45_000;
export const MOST_BYTES = 10 * 1024 * 1024;
/** A whole day of beats, each a record of its own */
export const LARGE_BYTES = 2 * MOST_BYTES;
export const tooLarge = (most: number): string => `an answer over ${most / 1024 / 1024} MB`;

/** “Too many requests” is one as soon as it begins, also when the rest is lost: Polar mustn't be asked again in spite of it. */
export const isNo = (status: number): boolean => status === 429;
