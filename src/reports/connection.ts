import { localOf, longDay } from "../days.js";
import { type Polar, sayTime } from "../polar/client.js";
import { kindsThat, NAMES } from "../polar/names.js";
import { readWatches } from "../polar/read.js";
import { lines, SOURCE } from "../say.js";
import { Tell } from "../tell.js";

/** The page where the person connects. `needed`: there's something for them to do */
export type WayIn = (needed: boolean) => Promise<string>;

/** Right also when Polar can't be asked */
export async function connectionReport(polar: Polar, wayIn: WayIn): Promise<string> {
  const { store, zone } = polar;
  let watches: string | undefined;
  if (store.get("signIn"))
    try {
      const found = readWatches(await polar.begin().get("devices", "/user-devices"));
      watches = found.length ? `Devices at Polar: ${found.join(", ")}.` : "Polar lists no devices.";
    } catch (err) {
      if (!(err instanceof Tell)) throw err;
      watches = `The list of devices couldn't be loaded: ${err.message}`;
    }
  // Only now: asking may have shown that it has ended
  const signIn = store.get("signIn");
  if (!signIn) return lines(store.get("ended") ? "Polar has ended the sign-in, so the person has to connect again." : `Polar isn't connected ${polar.place.here}.`, await wayIn(true));
  const those = (state: Parameters<typeof kindsThat>[1]) => kindsThat(signIn, state).map((kind) => NAMES[kind]).join(", ");
  const [refused, unasked] = [those("refused"), those("not asked")];
  const today = localOf(store.now(), zone).day;
  const until = store.pausedUntil;
  return lines(
    `Polar is connected ${polar.place.here} since ${longDay(localOf(signIn.since, zone).day, today)}.`,
    signIn.refused && "Polar doesn't accept the client secret any more, so the person has to enter it again.",
    until !== undefined && `Polar asks to wait until ${sayTime(until, store.now(), zone)}.`,
    signIn.scopes ? `Allowed: ${those("allowed") || "nothing"}.` : `Asked for: ${those("allowed")}. Polar didn't say what the person allowed.`,
    refused && `Not allowed: ${refused}. The person can connect again to allow it.`,
    unasked && `Not in this connection yet: ${unasked}. It's older than these, or the person's key at Polar doesn't allow them. The rest works. The person can connect again to add them.`,
    watches,
    // What was left out may have been left out on purpose
    await wayIn(Boolean(signIn.refused)),
    SOURCE,
  );
}
