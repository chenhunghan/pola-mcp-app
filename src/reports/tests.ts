import { longDay, longSpan, type Period } from "../days.js";
import type { Call } from "../polar/client.js";
import { between, type Found, type Json, isObject, readTests, type Test, word } from "../polar/read.js";
import { count, daysOnly, fixed, helpWithReason, inPieces, lines, noneFor, number, oddLine, parts, plain, tooOld } from "../say.js";

/** docs: the longest time without features */
const LONGEST = 90;
const MOST = 60;

async function testsOf(call: Call, from: string, last: string): Promise<Found<Test>> {
  const { items, odd } = await inPieces(from, last, LONGEST, async (w) => readTests(await call.get("tests", "/tests/list", [["from", w.from], ["to", w.to]])), (t) => t.day);
  return { items: items.toSorted((a, b) => (a.day < b.day ? 1 : -1)), odd };
}

const NONE = "result not given";
const pulse = (value: unknown): string | undefined => {
  const rate = between(20, value, 250);
  return rate === undefined ? undefined : `pulse ${number(rate)}`;
};
const ms = (name: string, value: unknown, usual?: unknown): string | undefined => {
  const [is, before] = [between(1, value, 3000), between(1, usual, 3000)];
  return is === undefined ? undefined : `${name} ${number(is)} ms${before === undefined ? "" : ` (usual ${number(before)})`}`;
};
/** "usual", "below usual". Undefined without something to compare with */
const against = (value: unknown, start: string): string | undefined => {
  const found = word(value, start);
  return found && found !== "NO_BASELINE" ? plain(found) : undefined;
};

function fitness(t: Json): string {
  const value = between(10, t["ownIndex"], 100);
  const level = word(t["fitnessClass"], "FITNESS_CLASS_");
  return `fitness test: ${value === undefined ? NONE : parts(`${number(value)} (comparable to VO2max)`, level && plain(level), pulse(t["averageHeartRate"]))}`;
}
function oxygen(t: Json): string {
  const status = word(t["testStatus"], "SPO2_TEST_");
  if (status !== undefined && status !== "PASSED") return `blood oxygen: the test didn't succeed (${plain(status)}), so there's no value`;
  const value = between(50, t["bloodOxygenPercent"], 100);
  const [level, usual] = [word(t["spo2Class"], "SPO2_CLASS_"), against(t["spo2ValueDeviationFromBaseline"], "DEVIATION_")];
  return `blood oxygen: ${value === undefined ? NONE : parts(`${number(value)} %`, level && plain(level), usual && (usual === "usual" ? "as usual" : usual), pulse(t["averageHeartRateBpm"]))}`;
}
function ecg(t: Json): string {
  const marks = Array.isArray(t["qualityMeasurements"]) ? t["qualityMeasurements"].filter(isObject).map((q) => word(q["qualityLevel"], "ECG_QUALITY_")) : [];
  // Values of a recording that Polar itself calls bad aren't told
  if (marks.length && marks.filter((m) => m === "LOW" || m === "NO_CONTACT").length * 2 > marks.length) return "ECG: the recording's quality was low, so there's no value";
  const usual = against(t["heartRateVariabilityLevel"], "ECG_HRV_LEVEL_");
  const hrv = ms("HRV", t["heartRateVariabilityMs"]);
  return `ECG: ${parts(pulse(t["averageHeartRateBpm"]), hrv && `${hrv}${usual ? ` (${usual})` : ""}`) || NONE}. Not a finding about the heart`;
}
function orthostatic(t: Json): string {
  const lying = parts(ms("heartbeat interval", t["rrAvgSupine"], t["rrLtAvgSupine"]), ms("HRV", t["rmssdSupine"], t["rmssdLtAvgSupine"]));
  const standing = parts(ms("heartbeat interval", t["rrAvgStand"], t["rrLtAvgStand"]), ms("HRV", t["rmssdStand"], t["rmssdLtAvgStand"]));
  const change = ms("shortest interval on standing up", t["rrMinStandup"], t["rrLtAvgMinStandup"]);
  return `orthostatic test: ${[lying && `lying ${lying}`, change, standing && `standing ${standing}`].filter(Boolean).join("; ") || NONE}`;
}
function jump(t: Json): string {
  const kind = word(t["jumpTestType"], "JUMP_TEST_TYPE_");
  const flights = (Array.isArray(t["jumps"]) ? t["jumps"] : []).filter(isObject).flatMap((j) => between(50, j["flightTime"], 2000) ?? []);
  const best = Math.max(0, ...flights);
  const recovery = isObject(t["legMuscleRecovery"]) ? word(t["legMuscleRecovery"]["recoveryStatus"], "RECOVERY_STATUS_") : undefined;
  // The height of a jump follows from the time in the air: g t² / 8
  return `jump test${kind ? ` (${plain(kind)})` : ""}: ${parts(best > 0 && `best ${fixed((981 * (best / 1000) ** 2) / 8)} cm, computed from ${number(best)} ms in the air`, flights.length > 0 && count(flights.length, "jump"), recovery && `leg muscles ${plain(recovery)}`) || NONE}`;
}
/** docs: the only values that Polar itself gives of it, beside the single beats */
function recording(t: Json): string {
  const [least, average, most] = [t["minimumHeartRate"], t["averageHeartRate"], t["maximumHeartRate"]].map((v) => between(20, v, 250));
  return `recording of heartbeats: ${average === undefined ? NONE : `pulse ${number(average)}${least === undefined || most === undefined ? "" : ` (${number(least)}–${number(most)})`}`}`;
}
function told(t: Test): string {
  if (t.fitness) return fitness(t.fitness);
  if (t.oxygen) return oxygen(t.oxygen);
  if (t.ecg) return ecg(t.ecg);
  if (t.orthostatic) return orthostatic(t.orthostatic);
  if (t.jump) return jump(t.jump);
  if (t.beats) return recording(t.beats);
  return `a test: ${NONE}`;
}

export async function testsReport(call: Call, period: Period): Promise<string> {
  const { today } = call;
  const { items, odd } = await testsOf(call, period.from, period.last);
  if (!items.length) {
    const why = await helpWithReason({ today, period, longest: LONGEST, what: "test", newest: async (from, last) => daysOnly(await testsOf(call, from, last)) });
    return lines([noneFor("tests", odd, undefined, "tests"), why, tooOld(period, today)].filter(Boolean).join(" "), oddLine(odd));
  }
  return lines(
    `Tests, ${longSpan(period, today)}:`,
    ...items.slice(0, MOST).map((t) => `${longDay(t.day, today)}, ${told(t)}.`),
    items.length > MOST && `Shown: the newest ${MOST} of ${items.length}. Ask for fewer days to see the others.`,
    oddLine(odd),
  );
}
