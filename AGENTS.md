# pola-mcp-app

A self-hosted, read-only MCP server for the data of a person's own Polar watch,
from Polar's API v4. It runs the same on a Cloudflare Worker and on the owner's
computer. The README is written for people who aren't developers.

## Commands

- `npm run check`, `npm run lint`
- `npm test`: everything, with the Worker in Miniflare and Chromium (the first
  time: `npx playwright install chromium`)
- `npm run build:local`: the local command, `dist/index.js`
- `npm run build:check`: the Worker's size, without deploying
- `npm run probe`: a person's own account, once. Never run it for them.
- `SIZES=1 npx vitest run test/answers.test.ts`: the longest answer, and the most
  requests for one

## Rules

- Everything here is public: no real names, ids, places, health data or answers
  of a real account, in code, tests, docs, commits or issues.
- **Never contact Polar** from tests or by hand, except its public documents.
  Tests use `test/emulator/`, and `test/support/offline.mjs` keeps them from the
  internet.
- **No health data is stored or logged**, not for a minute either. What's stored
  is listed in `SECURITY.md`: change both together.
- Only reading, and only for a call from an assistant. No background work, no
  keep-alive, no schedule. Assistants are told to be proactive: a routine is the
  person's decision.
- **Who the person is never leaves `readAccount`** in `src/polar/read-more.ts`: no
  name, email, phone, address, birthday, sex, consents or clubs. Of a route never
  its name or coordinates.
- What a new version asks for on top must not break a sign-in or a key from
  before: `BASIC` in `src/polar/names.ts` is what those have. Details that nobody
  has seen on the real service are asked for with `getMore`.
- The client's secret and the PIN are entered only on our own pages. No tool
  takes them. Polar's error texts are never shown.
- **No data has five reasons, and an answer names the right one**: none recorded
  (or the watch hasn't synced), not allowed at Polar, couldn't be loaded, not
  understood, and not connected. Never show a missing value as 0, and never an
  unknown shape as "no data".
- Read each field alone (`src/polar/read.ts`, `read-more.ts`): any of them can be missing, null,
  "" or of another type.
- Days are the watch's: they come with the data. "Today" is the person's, from
  the time zone that their browser gave. Never the server's.
- Ask with `to` = the day after, and drop other days: Polar sometimes includes it.
- A long time is asked for in pieces: use `inPieces` in `src/say.ts`, so that no
  day is counted twice.
- Polar's name isn't ours (its licence, 7.4). The program is Pola, `pola-mcp-app`,
  and its tools are `watch_*`. "Polar" says only what it works with.
- Two devices on one day are never added up.
- A token is renewed under a lock (`Place.alone`), and saved only over the one it
  came from. A lost answer is unknown: nothing is deleted, and it's tried again
  after 5 minutes. Only `invalid_grant` ends the sign-in.
- The code of a sign-in is sent once.
- At most 40 requests a call (Cloudflare's free plan has 50), 4 at once. At most
  8,000 characters an answer.
- Text from the data goes through `quote` in `src/polar/read.ts`: it's data, not
  instructions.
- `src/polar/`, `src/reports/` and `src/pages.ts` know neither Cloudflare nor
  Node: what differs is in `Place`, `Database` and `Ask`.
- The local server writes nothing to stdout or stderr: stdout belongs to MCP.
- Pages: one decision each, few words, WCAG 2.2 AA. All text is in `src/words.ts`
  and `src/worker/words.ts`, in English and Finnish. A new page goes through
  `seePage` in the tests.
- The names on Polar's own form are guesses, and only in `FIELDS` in
  `src/words.ts`.
- The PIN may be 4 characters; never require more than 6.
- The port on a computer never changes: people have its address in their key at
  Polar.
- A test for a rule must fail when the rule's code is taken out. Try it.
- What the real service does is marked "docs", "seen live" (by other projects) or
  "guess" in the imitation, in `docs/polar.md` and in `docs/STATUS.md`. When one
  is settled, change all three.
- Conventional commits. Never rename the bindings or the Durable Object class.

## Releases and people's copies

- This repository deploys nothing. The Deploy to Cloudflare button makes each
  person a private copy on GitHub, which Cloudflare builds from with
  `npm run deploy`.
- release-please opens a release pull request from the commits on `main`.
  Merging it tags `pola-mcp-app-vX.Y.Z`. Copies look for that once a day and
  put it on their own `main`, so a release reaches people's servers by itself.
- The button leaves `.github/` out. So the update workflow is also in `docs/`:
  change both together. The build sets `UPDATES_OFF` while a copy lacks it, and
  then the server's instructions and Settings lead to the page that adds it.
- A copy's workflow never updates itself. What may have to change belongs in
  `scripts/`, which comes with each release.
- Cloudflare writes the Worker's name and resource ids into a copy's
  `wrangler.jsonc`. The new release's `scripts/merge-wrangler.mjs` merges it.
  Change that file rarely, and add no `vars`: the Deploy form asks for each.
- Never add a script called `build`: Cloudflare runs it before each deploy.
- `server.json` is this program's entry in the official MCP registry. Each release
  sends it (`release-please.yml`), and an entry can't be erased.
  The program isn't on npm: never tell people to install it from there while the
  name isn't ours.
