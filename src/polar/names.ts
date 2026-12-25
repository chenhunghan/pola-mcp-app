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

export type Kind = "sleep" | "recharge" | "workouts" | "activity" | "heart" | "tests" | "temperature" | "plan" | "sports" | "devices";

/** Only what the tools use, and never the profile */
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
};

/** What the person left out at Polar. Undefined scopes: Polar didn't say, so nothing is known to be missing */
export const missingOf = (scopes: string[] | undefined): Kind[] => (scopes ? KINDS.filter((kind) => !scopes.includes(SCOPES[kind])) : []);
