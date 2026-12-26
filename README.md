# pola-mcp-app: ask an AI assistant about your Polar watch

Ask Claude, ChatGPT, Muse or another AI assistant about what your Polar watch has measured. For example:

- How did I sleep, and am I ready for a hard workout today?
- Is my HRV going up or down this month?
- How much have I run in each of the last six weeks, and is the load rising too fast?
- How was yesterday's run: pulse zones, laps, load?
- Do I sleep worse after evening workouts?
- How many steps have I taken this week?
- What's planned for the weekend, and does it fit how I've recovered?
- How has my weight changed since the summer, and what did I write in the diary?
- What was my HRV during yesterday's nap?
- Why is last night missing?
- Every morning at 8, tell me how I slept and what to do with the day.

Suomeksi: kysy tekoälyavustajalta, mitä Polar-kellosi on mitannut: uni, Nightly Recharge, harjoitukset, kuormitus, askeleet, syke, testit, suunnitellut harjoitukset, päiväkirja ja kehon arvot. Voit kysyä suomeksi, ja sivut ovat myös suomeksi. Epävirallinen: Polar ei ole tehnyt tai hyväksynyt tätä.

> **Unofficial.** Polar didn't make, check or approve it. It needs a Polar Flow account and a key of your own, which Polar gives for free.

> **It isn't medical advice.** Numbers from a watch are estimates.

## What it can tell

- **Sleep:** when, how long, stages, interruptions and score.
- **Nightly Recharge:** the status, ANS charge, HRV, pulse and breathing in the night, beside what's usual for you.
- **Workouts:** the list with sums by week and sport, and one workout with zones, laps, power, load, strength rounds and notes.
- **Activity:** steps, and time spent sitting, lightly active and more.
- **Heart rate** by the hour.
- **Tests:** fitness, orthostatic, jumps, blood oxygen and wrist ECG.
- **Skin temperature** in the night.
- **Planned and saved workouts,** and how long and hilly their routes are.
- **The diary:** weight, how you felt and recovered, notes and feedback.
- **HRV of any stretch of time,** such as a nap, computed from single heartbeats.
- **When you wore the watch,** and when you were asleep or awake, naps too.
- **Your settings:** height, weight, heart rate limits, sleep goal, zones for each sport, your Polar subscription.
- **Syncs that failed and faults of the watch,** which can explain missing data.

An answer looks like this (the numbers are invented):

> Friday 25 December 2026\
> Sleep: asleep 7 h 12 min, in bed 24 Dec 23:08 – 25 Dec 6:49 (7 h 41 min), score 78, deep 1 h 20 min, REM 1 h 47 min.\
> Nightly Recharge: OK (4 of 6). HRV 41 ms, usual 38.\
> Workouts, last 7 days: 4, 3 h 50 min, training load 312. The three weeks before: training load 260 a week.\
> Steps: 3,204 so far today until 14:05, 9,870 yesterday.\
> Source: Polar Flow.

It only reads: it can't change anything in your Polar account. Polar also gives your name, email, phone, address, birthday, consents and clubs with the settings. **The program never passes those on.**

## What it can't

- **What may not work yet.** It was built from Polar's public documents. One person has tried it, with a Polar Ignite 3: sleep, Nightly Recharge, workouts, steps and skin temperature work. **Heart rate, tests and plans haven't been seen with data yet, and the diary and what comes after it in the list above haven't been tried with a real watch.** [What's still a guess](docs/STATUS.md)
- **Only what your watch has sent to Polar Flow.** Today's data comes when the watch has synced. An answer says when something wasn't recorded, wasn't allowed, or couldn't be loaded.
- **One sleep a day.** Polar counts a day of sleep from 18:00 to 18:00 and keeps the longest sleep in it. While last night's record is missing, the Flow app can show a short sleep of the evening before as today's. An answer says that it isn't the night.
- **Not everything in the Flow app:** cardio load status, SleepWise, maps of your routes and your profile picture aren't there.
- **One Polar account** for each copy of this program.

## Two ways to run it

Both do the same, and are free.

| | [On Cloudflare](#on-cloudflare) | [On your own computer](#on-your-own-computer) |
| --- | --- | --- |
| Works with | any assistant, also on your phone and the web | assistants on that computer |
| Works while | always | the computer is on |
| You need | a Cloudflare and a GitHub account | [Node.js](https://nodejs.org) 22.19 or newer |

## Before you begin

**Your health data goes to the company that runs your assistant,** and is kept there by its rules. So does everything you ask.

Polar gives data only to a key of your own, and you agree to [its terms](https://www.polar.com/en/legal/polar-api-agreement) when you make one. Read [Is this allowed?](#is-this-allowed) first.

## On Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account. Cloudflare puts your own copy of this program on GitHub, and runs your server from it.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/pola-mcp-app)

1. Press **Deploy to Cloudflare**, log in, and connect GitHub when it asks. Tick **Create private Git repository**.
2. Enter **OWNER_PIN**: a new PIN that only you know, at least 4 characters and not an easy one such as 1234. Leave everything else as it is, and press **Deploy**.
3. Open your server's address, `https://pola-mcp-app.<you>.workers.dev`, and enter your PIN. It leads you through the rest: getting your key from Polar, connecting Polar, and adding the server to your assistant.
4. Open your server's address again, then **Settings**, then **Updates**, and follow the steps.

Never type your PIN or your key into a chat: your server asks for them on its own pages.

### Updates

Your copy looks for a new version every day, and Cloudflare then updates your server. Your PIN, Polar and assistants stay connected. To update at once: your copy on GitHub, then *Actions* → **Update pola-mcp-app** → *Run workflow*.

Whoever controls this repository can then change what your server does. Turn updates on only if you trust that. Without them your server stays as it is, also when Polar changes something and it stops working.

### Removing it

1. On your server's page, open **Settings**, then **Polar**, and press **Delete everything**. Then [end it at Polar too](#how-to-end-it).
2. In Cloudflare, open the Worker's **Bindings**, and note the name of the KV namespace behind `OAUTH_KV`. It holds which assistants are connected.
3. Delete the Worker, and then that namespace, under **Storage & databases → KV**: it isn't deleted with the Worker.
4. Delete your copy on GitHub.

## On your own computer

For assistants that run on that computer, such as Claude Code and Claude Desktop. It isn't on npm, so you build it yourself, with [Git](https://git-scm.com) and Node.js:

```sh
git clone https://github.com/chenhunghan/pola-mcp-app.git
cd pola-mcp-app
npm ci && npm run connect
```

The last line opens a page in your browser that leads you through getting your key and connecting Polar. For Claude Code, then run this in the same folder:

```sh
claude mcp add --scope user pola -- node "$PWD/dist/index.js"
```

For another assistant, add a local (stdio) MCP server there, with the command `node` and the full path of `dist/index.js`.

**To update,** run `git pull && npm ci && npm run build:local` in the folder, and restart your assistant.

**To delete it,** run `node dist/index.js reset` in the folder, which deletes what it kept. Then [end it at Polar too](#how-to-end-it), remove the server from your assistant, and delete the folder.

## Is this allowed?

**Nothing in [Polar's terms](https://www.polar.com/en/legal/polar-api-agreement) says that it is.** They're written for companies, not for one person's own use, and we haven't asked Polar. Read in December 2026, these are the points to know:

- **You answer for it (5.3, 5.6).** Whoever makes the key agrees to the terms and is responsible for the data that it gives, also towards Polar if something goes wrong. That's you, not us.
- **Passing data on (3.1.1).** Data may not go to "external sources without the explicit Member permission". Your assistant's company is such a source. The member is you, and you give the permission when you connect.
- **Competing with Polar (2.2).** The key may not be used for a service that's similar to Polar's own or competes with it. One person reading their own data isn't meant as one, but that's our reading, not Polar's.
- **The name (7.4).** Nobody may use Polar's name as their own without its consent. This program is called Pola, and says "Polar" only to tell what it works with.
- **Your key is for you.** Don't let others use it, or your server.
- **Polar can end it** at any time, and may ask for money later. It's free now.

**Routines are your decision.** Assistants are told that they may look by themselves when it helps you, and may offer to do it every morning. Each time, data goes to the assistant's company. Tell yours if you don't want that. The program itself does nothing in the background.

## Privacy

- **It keeps no health data and no log.** Each answer is fetched from Polar when your assistant asks, passed on, and forgotten.
- **It keeps** your key, the sign-in to Polar, which kinds of data were asked for and allowed, your time zone and the names of sports, encrypted, on your own server or computer.
- **Nobody else gets anything:** not us, and there's no telemetry.
- **Your assistant's company sees** what you ask and every answer.

Details: [SECURITY.md](SECURITY.md).

## How to end it

1. **Here:** on the program's page, press **Disconnect Polar**, or **Delete everything**. Your assistant can give you the page's address, and `npm run connect` opens it on your own computer.
2. **At Polar:** end the permission at [account.polar.com](https://account.polar.com). The program can't do that for you.
3. **Your key:** delete the client at [admin.polaraccesslink.com](https://admin.polaraccesslink.com).

What your assistant has already read stays in its chat history.

## When something is wrong

- **Polar shows an error about the address:** the address in your key at Polar must be exactly the one that the page shows. A key can have several.
- **Something is missing that's in the Flow app:** has the watch synced? Ask your assistant whether Polar is connected: it says what you didn't allow. Connect again to allow it.
- **You connected before version 0.2:** what you had goes on working. To add the diary and the other new kinds, connect again on the page, and tick them all when Polar asks. If Polar shows an error instead, see that all three kinds of data are ticked for your key at [admin.polaraccesslink.com](https://admin.polaraccesslink.com), or go on with the basics.
- **"Polar asks to wait":** it was asked too often. It goes on by itself at the time that's said.
- **"Polar has ended the sign-in":** connect again on the page. Your key is still there.
- **The page can't open on your computer:** another assistant has it open already. Finish there, or close that assistant.
- **You forgot your PIN:** in Cloudflare, open your Worker, then *Settings* → *Variables and Secrets*, and change `OWNER_PIN`.

## Development

```sh
npm ci
npx playwright install chromium
npm run check && npm run lint && npm test
npm run dev                    # the Worker on this computer; put OWNER_PIN in .dev.vars first
```

The tests never reach Polar: [test/emulator](test/emulator) imitates it, with an invented person. [AGENTS.md](AGENTS.md) says how the program is built, [docs/polar.md](docs/polar.md) what's known of Polar's service, and [docs/STATUS.md](docs/STATUS.md) what's still a guess.

**You have a Polar watch and want to help?** Run `npm run probe` after connecting. It asks Polar at most 90 times and prints how the answers are built: which fields are there, and yes or no to the guesses. No health value, date, name or id, and nothing about who you are. Read it, and share it in an issue if you like.

## Licence

[MIT](LICENSE). Polar, Nightly Recharge and other names are Polar Electro Oy's, and are used only to say what this program works with.
