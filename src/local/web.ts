/** The program's own pages, for this computer only. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readForm } from "../form.js";
import { Tell } from "../tell.js";

export interface Ask {
  url: URL;
  headers: Record<string, string>;
  /** A form from our own page */
  form: URLSearchParams | undefined;
}
export type Pages = (ask: Ask) => Promise<Response>;
export interface Web {
  close(): void;
}

/** Both: a browser may take either for "localhost" */
const HERE = ["127.0.0.1", "::1"];

/** Serves them at an address that only this computer reaches. It doesn't keep the program running. */
export async function serve(port: number, pages: Pages): Promise<Web> {
  const host = `localhost:${port}`;
  const origin = `http://${host}`;
  const servers: Server[] = [];
  const close = () => {
    for (const server of servers) {
      server.close();
      server.closeAllConnections();
    }
  };
  for (const address of HERE) {
    const server = createServer((req, res) => {
      // Another name for this address means a website pointed its own domain here
      if (req.headers.host !== host) return void res.writeHead(403).end();
      answer(req, res, origin, pages).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end("Something went wrong. Ask your assistant to connect Polar again.");
      });
    });
    try {
      await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, address, resolve));
    } catch (err) {
      // A computer without IPv6
      if (address === "::1" && ["EADDRNOTAVAIL", "EAFNOSUPPORT"].includes((err as { code?: string }).code ?? "")) continue;
      close();
      if ((err as { code?: string }).code === "EADDRINUSE") throw new Tell(`The page for connecting Polar can't open: ${origin} is already in use, probably by such a page that another assistant opened. The person can finish there, or close that assistant and try again.`);
      throw err;
    }
    server.unref();
    servers.push(server);
  }
  return { close };
}

async function answer(req: IncomingMessage, res: ServerResponse, origin: string, pages: Pages): Promise<void> {
  const form = await readForm(req);
  // Joined, not resolved: resolving "//evil.example/paste" gives another host
  const url = new URL(origin + (req.url?.startsWith("/") ? req.url : "/"));
  const response = await pages({
    url,
    headers: Object.fromEntries(Object.entries(req.headers).flatMap(([name, value]) => (typeof value === "string" ? [[name, value]] : []))),
    form: req.method === "POST" && req.headers.origin === origin ? form : undefined,
  });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}
