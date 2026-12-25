/** Polar's addresses, and what this program asks to read. Where each fact comes from: docs/polar.md */
import packageJson from "../../package.json" with { type: "json" };

export const DATA = "https://www.polaraccesslink.com/v4/data";
export const AUTHORIZE = "https://auth.polar.com/oauth/authorize";
export const TOKEN = "https://auth.polar.com/oauth/token";
/** Where a person makes their own client */
export const ADMIN = "https://admin.polaraccesslink.com";
/** Where a person ends a permission */
export const ACCOUNT = "https://account.polar.com";
/** Below the program's own address. Polar compares it exactly, so it never changes */
export const BACK_PATH = "/polar/back";

/** Says honestly who asks */
export const USER_AGENT = `${packageJson.name}/${packageJson.version} (unofficial, a person's own assistant)`;

export type Kind = "sleep" | "recharge" | "workouts" | "activity" | "heart" | "tests" | "temperature" | "plan" | "sports" | "devices" | "diary" | "beats" | "wearing" | "profile" | "routes" | "syncs" | "subscription";

/** One for each kind of data. Polar has no others that a tool could use */
export const SCOPES: Record<Kind, string> = {
  sleep: "sleep:read",
  recharge: "nightly_recharge:read",
  workouts: "training_sessions:read",
  activity: "activity:read",
  heart: "continuous_samples:read",
  tests: "tests:read",
  temperature: "temperature_measurement:read",
  plan: "training_targets:read",
  sports: "sports:read",
  devices: "devices:read",
  diary: "calendar:read",
  beats: "ppi_data:read",
  wearing: "skin_contact:read",
  profile: "profile:read",
  routes: "routes:read",
  syncs: "telemetry:read",
  subscription: "user_subscription:read",
};
export const KINDS = Object.keys(SCOPES) as Kind[];

/** What an answer calls each */
export const NAMES: Record<Kind, string> = {
  sleep: "sleep",
  recharge: "Nightly Recharge",
  workouts: "workouts",
  activity: "steps and activity",
  heart: "heart rate",
  tests: "tests",
  temperature: "skin temperature",
  plan: "planned workouts",
  sports: "names of sports",
  devices: "devices",
  diary: "the diary",
  beats: "beat-to-beat intervals",
  wearing: "when the watch was worn",
  profile: "the profile",
  routes: "planned routes",
  syncs: "syncs and faults",
  subscription: "the subscription",
};

/** What the program asked for before it could read the others. A sign-in from then doesn't say what it asked for, and a key from then may not allow more */
export const BASIC: Kind[] = ["sleep", "recharge", "workouts", "activity", "heart", "tests", "temperature", "plan", "sports", "devices"];
export const scopesOf = (kinds: Kind[]): string[] => kinds.map((kind) => SCOPES[kind]);

export interface Allowed {
  /** What Polar said that it gave. Missing when it didn't say */
  scopes?: string[] | undefined;
  /** What it was asked for. Missing in a sign-in that's older than this note */
  asked?: string[] | undefined;
}
/** `not asked`: the sign-in is older than this kind, or the key didn't allow it. `refused`: it was asked for, and Polar didn't give it */
export function stateOf({ scopes, asked = scopesOf(BASIC) }: Allowed, kind: Kind): "allowed" | "refused" | "not asked" {
  const scope = SCOPES[kind];
  if (scopes?.includes(scope)) return "allowed";
  if (!asked.includes(scope)) return "not asked";
  return scopes ? "refused" : "allowed";
}
export const kindsThat = (allowed: Allowed, state: ReturnType<typeof stateOf>): Kind[] => KINDS.filter((kind) => stateOf(allowed, kind) === state);
