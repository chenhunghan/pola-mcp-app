/** A person's computer: the built command, with a home folder of its own, an imitated Polar, and a browser that only writes down what it's told to open. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { openStore, thisComputer } from "../../src/files.js";
import { Polar } from "../../src/polar/client.js";
import { Setup } from "../../src/setup.js";
import type { Profile } from "../emulator/person.js";
import { FakePolar } from "../emulator/polar.js";
import { connect } from "./here.js";
import { later, temporaryFolder, until } from "./setup.js";

export const COMMAND = resolve("dist/index.js");

/** With `ready`, the person has connected Polar before. */
export async function computer({ ready = true, profile = "full" as Profile, command = COMMAND } = {}) {
  const fake = await new FakePolar(profile).start();
  later(() => fake.stop());
  const home = temporaryFolder();
  const folder = join(home, ".pola-mcp-app");
  const [bin, log] = [join(home, "bin"), join(home, "opened.txt")];
  mkdirSync(bin);
  for (const name of ["open", "xdg-open"]) {
    writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$1" >> '${log}'\n`);
    chmodSync(join(bin, name), 0o755);
  }
  if (ready) {
    mkdirSync(folder);
    const setup = new Setup(new Polar(openStore(folder), { ...thisComputer(folder), send: fake.send }));
    if ((await connect(setup, fake)) !== "done") throw new Error("Not connected");
    fake.heard = [];
  }
  const env: Record<string, string> = {
    PATH: `${bin}:${process.env["PATH"]}`,
    HOME: home,
    TMPDIR: home,
    TZ: "Europe/Helsinki",
    NODE_OPTIONS: `--import=${resolve("test/support/offline.mjs")}`,
    FAKE_POLAR: fake.url,
  };
  const opened = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
  const start = (args: string[] = []): ChildProcessWithoutNullStreams => {
    const child = spawn(process.execPath, [command, ...args], { env, cwd: home });
    later(() => child.kill("SIGKILL"));
    return child;
  };
  return {
    fake,
    home,
    folder,
    opened,
    start,
    /** As in a terminal */
    run: (args: string[]) =>
      new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
        const child = start(args);
        let [stdout, stderr] = ["", ""];
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.once("close", (code) => done({ code, stdout, stderr }));
      }),
    async assistant(): Promise<Client> {
      const client = new Client({ name: "test", version: "1" });
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [command], env, cwd: home, stderr: "pipe" }));
      later(() => client.close().catch(() => undefined));
      return client;
    },
    /** The person's browser, at the page that has opened */
    async person() {
      const first = new URL(await until("a page to open", () => opened().at(-1)));
      const get = (path: string) => fetch(`${first.origin}/${path}${path.includes("?") ? "&" : "?"}t=${first.searchParams.get("t")}`, { redirect: "manual" });
      const send = (form: Record<string, string>) => fetch(first, { method: "POST", headers: { Origin: first.origin }, body: new URLSearchParams(form), redirect: "manual" });
      return {
        first,
        get,
        send,
        /** Gets a key, says yes at Polar, and comes back. The page that says how it went */
        async connects(): Promise<string> {
          const { id, secret } = fake.register(`${first.origin}/polar/back`);
          await send({ action: "keys", id, secret });
          const to = (await get("go")).headers.get("location") ?? "";
          return (await fetch(fake.allowAt(to))).text();
        },
      };
    },
  };
}
