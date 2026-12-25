import { localOf, shortDay } from "../days.js";
import type { Call } from "../polar/client.js";
import type { Found } from "../polar/read.js";
import { type Fault, paged, readEvents, readFaults, readSyncs } from "../polar/read-more.js";
import { apart, count, lines, oddLine, parts, plain } from "../say.js";

const MOST_PAGES = 5;
const MOST = 10;

/** `more`: Polar has pages that weren't asked for */
async function pages<T>(call: Call, path: string, read: (page: unknown) => Found<T>): Promise<Found<T> & { more: boolean }> {
  const all: Found<T> = { items: [], odd: 0 };
  let token: string | undefined;
  for (let n = 0; n < MOST_PAGES; n++) {
    const { page, next } = paged(await call.get("syncs", path, token === undefined ? [] : [["pageToken", token]]));
    const { items, odd } = read(page);
    all.items.push(...items);
    all.odd += odd;
    // The same page again would go on forever
    if (!next || next === token) return { ...all, more: false };
    token = next;
  }
  return { ...all, more: true };
}
const further = (more: boolean): string | false => more && `Polar has more than these: only its first ${MOST_PAGES} pages were read, and it doesn't say in which order they come.`;

async function syncs(call: Call): Promise<string> {
  const { items: all, odd, more } = await pages(call, "/mobile-telemetry-entries", readSyncs);
  const items = all.toSorted((a, b) => b.at - a.at);
  const [newest] = items;
  if (!newest) return lines(odd ? "Syncs: nothing that could be read." : "Syncs: Polar has no notes from the phone's app about them. That doesn't mean that there were none.", further(more), oddLine(odd));
  const when = (at: number) => ((l) => `${shortDay(l.day, call.today)} ${l.clock}`)(localOf(at, call.zone));
  const bad = items.filter((s) => s.failed || s.cancelled);
  const good = items.find((s) => s.failed === false && !s.cancelled);
  const unclear = items.filter((s) => s.failed === undefined && !s.cancelled).length;
  return lines(
    `Syncs that the phone's app noted: ${items.length}, since ${when(items.at(-1)!.at)}. ${good ? `The newest without a failure: ${when(good.at)}.` : unclear ? "None is noted as having gone well." : "All of them failed or were cancelled."}${unclear ? ` For ${count(unclear, "sync", "syncs")} it isn't noted whether it worked.` : ""}`,
    bad.length > 0 && `Failed or cancelled: ${bad.slice(0, MOST).map((s) => `${when(s.at)} ${s.failed ? "failed" : "cancelled"}${s.why ? ` ${s.why}` : ""}`).join("; ")}${bad.length > MOST ? `; and ${bad.length - MOST} more` : ""}.`,
    newest.saving === true && "The phone's battery saving is on for the app, which can stop syncs in the background.",
    parts(newest.app, newest.phone) && `App and phone: ${parts(newest.app, newest.phone)}.`,
    further(more),
    oddLine(odd),
  );
}
async function faults(call: Call): Promise<string> {
  const { items: all, odd, more } = await pages(call, "/error-logs", readFaults);
  const at = (f: { day: string; clock: string }) => `${f.day} ${f.clock.padStart(5, "0")}`;
  const items = all.toSorted((a, b) => (at(a) < at(b) ? 1 : -1));
  if (!items.length) return lines(odd ? "Faults of the watch: nothing that could be read." : "Faults of the watch: Polar has none.", further(more), oddLine(odd));
  const told = (some: Fault[]) => `${some.slice(0, MOST).map((f) => `${shortDay(f.day, call.today)} ${f.clock} (${parts(f.watch, f.firmware && `firmware ${f.firmware}`, f.battery !== undefined && `battery ${f.battery} %`, f.doing && (f.doing === "EXERCISE" ? "during exercise" : plain(f.doing))) || "nothing more is given"})`).join("; ")}${some.length > MOST ? `; and ${some.length - MOST} more` : ""}`;
  const [tests, crashes] = [items.filter((f) => f.test), items.filter((f) => !f.test)];
  return lines(
    crashes.length > 0 ? `The watch's software crashed ${count(crashes.length, "time")}: ${told(crashes)}.` : "Faults of the watch: Polar has none but test crashes.",
    tests.length > 0 && `Test crashes, which Polar notes as a kind of their own and which needn't be a fault: ${told(tests)}.`,
    further(more),
    oddLine(odd),
  );
}
async function events(call: Call): Promise<string> {
  const { items, odd, more } = await pages(call, "/telemetry-logs", readEvents);
  const times = new Map<string, number>();
  for (const event of items.flatMap((i) => i.said)) times.set(event, (times.get(event) ?? 0) + 1);
  const all = [...times].sort((a, b) => b[1] - a[1]);
  if (!all.length) return lines(odd > 0 && "The watch's notes: nothing that could be read.", oddLine(odd));
  return lines(`Notes of the watch, for which Polar gives no day: ${all.slice(0, MOST).map(([event, n]) => `${event} ${n === 1 ? "once" : `${n} times`}`).join(", ")}${all.length > MOST ? `, and ${count(all.length - MOST, "other kind")}` : ""}.`, further(more), oddLine(odd));
}

export async function syncReport(call: Call): Promise<string> {
  const { got, failed } = await apart(() => syncs(call), () => faults(call), () => events(call));
  return lines(...got, ...failed.map((message) => `Couldn't be loaded: ${message}`));
}
