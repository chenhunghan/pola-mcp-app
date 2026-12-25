/**
 * The command. Without a word after it, it's an MCP server on stdio for the
 * assistant that started it. The others are for the person, in a terminal.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import packageJson from "../package.json" with { type: "json" };
import { Damaged, openFolder, openStore, thisComputer } from "./files.js";
import { Connect } from "./local/connect.js";
import { Polar } from "./polar/client.js";
import { ACCOUNT, ADMIN } from "./polar/names.js";
import { probe } from "./probe.js";
import { createServer } from "./server.js";
import { Setup } from "./setup.js";
import { Tell } from "./tell.js";

const HELP = `${packageJson.name} ${packageJson.version}, unofficial, not from Polar

An assistant starts it without anything after its name. You can use:
  connect   connect Polar, change or end it, in your browser
  probe     show how Polar's answers are built, without what they say
  reset     delete the sign-in, your key and everything else saved
`;

const say = (line: string): void => void process.stdout.write(`${line}\n`);

/** What to do before the program ends */
let tidy: (() => Promise<void>) | undefined;
let ending: Promise<void> | undefined;
/** Ends the program, but not between Polar changing the sign-in and saving it. */
function end(): void {
  ending ??= (async () => {
    await tidy?.().catch(() => undefined);
    setImmediate(() => process.exit());
  })();
}

function partsOf(folder: string) {
  const polar = new Polar(openStore(folder), thisComputer(folder));
  const page = new Connect(new Setup(polar));
  tidy = () => page.close();
  return { polar, page };
}

function runServer(folder: string): void {
  // Standard output belongs to MCP, and nothing is logged anywhere
  for (const way of ["log", "info", "debug", "warn", "error"] as const) console[way] = () => undefined;
  const { polar, page } = partsOf(folder);
  // The assistant has gone
  process.stdin.once("end", end).once("close", end);
  process.stdout.once("error", end);
  serveStdio(() => createServer(polar, page.tell));
}

const HOW_IT_ENDED = { connected: "Polar is connected.", disconnected: "Polar is disconnected.", deleted: "Everything saved is deleted." };

async function connectHere(page: Connect): ReturnType<Connect["ended"]> {
  const url = await page.start();
  say(`A page has opened in your browser. If it hasn't, open this address on this computer:\n${url}\n\nFinish on that page. This waits until you're done there.\n`);
  const done = await page.ended();
  // The page that says so is still loading
  if (done) await new Promise((loaded) => setTimeout(loaded, 2000));
  await page.close();
  say(done ? HOW_IT_ENDED[done] : "Polar wasn't connected.");
  return done;
}

async function main(command: string | undefined): Promise<void> {
  if (command === undefined) return runServer(openFolder());
  switch (command) {
    case "connect":
      process.exitCode = (await connectHere(partsOf(openFolder()).page)) ? 0 : 1;
      break;
    case "probe": {
      const { polar, page } = partsOf(openFolder());
      const connected = polar.store.get("signIn") !== undefined || (await connectHere(page)) === "connected";
      process.exitCode = connected && (await probe(polar, say)) ? 0 : 1;
      break;
    }
    case "reset": {
      const folder = openFolder();
      try {
        openStore(folder).forget();
      } catch (err) {
        if (!(err instanceof Damaged)) throw err;
        for (const file of ["data.sqlite", "data.sqlite-journal"]) rmSync(join(folder, file), { force: true });
      }
      say(`Everything saved is deleted from ${folder}.\nTo end the permission at Polar too, go to ${ACCOUNT}\nYour key stays at Polar until you delete it at ${ADMIN}`);
      break;
    }
    default:
      say(HELP);
      process.exitCode = ["help", "--help", "-h", "--version", "-v"].includes(command) ? 0 : 1;
  }
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, end);
main(process.argv[2]).catch((err: unknown) => {
  // Its own words. The rest is a fault, and its text could hold personal data
  const known = err instanceof Tell || (err instanceof Error && err.constructor === Error && !("code" in err));
  process.stderr.write(`${known ? err.message : "Something in this program went wrong."}\n`);
  process.exit(1);
});
