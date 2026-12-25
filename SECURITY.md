# Security

What this program protects, and what it can't, on [your own computer](#on-your-own-computer) and [on Cloudflare](#on-cloudflare).

## Reporting a problem

Use **Report a vulnerability** on this repository's *Security* tab, not a public issue. Say what you found, how to repeat it, and the version. Never include a PIN, a key or health data.

Problems at Polar, Cloudflare, GitHub or an assistant belong with them.

## Your health data

- **It's never written down.** An answer is made in memory from what Polar sends, and is gone after that. There's no log and no telemetry.
- **It's only read when an assistant asks,** which can be in a routine you've set up. Nothing runs in the background, not even to keep the sign-in alive.
- **Who you are stays out of it.** With your settings Polar also gives your name, email, phone, address, birthday, sex, consents and clubs. The program reads only body values, goals and settings from that answer, and never passes on the rest. Of a planned route it tells the length and height, not its name or where it goes. The names that you gave to workouts, plans and favourites are told, so that you can tell them apart: when you named one after a place, your assistant reads that.
- **It can't be changed:** the only things ever sent are questions, and what the sign-in needs.
- **Your assistant keeps what it was told**, in its chat history and by its company's rules. This program has no say in that.

## Who learns what

| Who | When | What |
| --- | --- | --- |
| Polar (`auth.polar.com`, `www.polaraccesslink.com`) | You connect, or an assistant asks | Your key, which kinds of data and which days, this program's name and version, and your internet address, or one of Cloudflare's |
| The company behind your assistant | Your assistant asks | The question and the answer |
| Cloudflare, if your server is there | Always | It runs your server, so it could see everything that passes through |

From Cloudflare, requests also carry a header, `CF-Worker`, with the domain your server is on, such as `<you>.workers.dev`. That name is one you chose.

Polar is asked at most 40 times for one question of an assistant, and 4 at a time. When it says that it's too much, nothing is asked until the time it names, a day at most, or for 15 minutes when it names none.

## What's kept

| What | Until |
| --- | --- |
| Your client ID and secret from Polar | You press **Delete everything**. After you save others, the old ones stay with the sign-in they made until you connect again, and up to an hour in an attempt to connect |
| The sign-in: two tokens, when the first ends, which kinds of data were asked for and allowed, when you connected | You disconnect, or Polar ends it |
| Your time zone, as your browser gave it | You disconnect |
| That Polar ended the sign-in | You connect again, or disconnect |
| An attempt to connect, with its one-time code for the way back and the kinds of data it asks for | An hour |
| Until when Polar asked to wait | An hour, or as long as Polar asked, a day at most |
| Polar's names of sports | 30 days |
| On Cloudflare: a fingerprint of your PIN, to notice a new one, how often the settings were closed, and the key that everything is encrypted with | You delete the server |
| On Cloudflare: wrong PINs and new connections, with the internet address they came from hashed, and which assistants you disconnected | A day, and 61 days for the last |

What has ended isn't used any more. It's deleted when something new is written.

Your key and PIN are entered only on the program's own pages. No tool takes them, and assistants are told never to ask for them. No page, answer or error shows the secret or a token again, nor the words of Polar's errors.

## On your own computer

Everything is in `~/.pola-mcp-app` (another folder with `POLA_MCP_APP_DIR`), mode 700, files mode 600: `data.sqlite`, `key` and `lock`.

- What's kept is encrypted (AES-256-GCM) with the key beside it. So this protects a copy of the one file, not against someone who can read the whole folder, such as another program you run.
- The pages for connecting are at `http://localhost:27318`, which only this computer reaches, and only while they're needed: at most an hour after the last use. Their address holds a random secret, so another website can't open them. Someone else who uses this computer at the same time may see that address among its running programs at the moment when the browser opens. A request under another name than `localhost:27318` is refused.
- The way back from Polar has no such secret, because Polar compares the address. A one-time code of 256 bits lets it in, once, within 10 minutes. The page after that leads on to the others.
- Another program on your computer could take port 27318 before this one does. Then the page doesn't open here, and says so. If you're asked for your key on a page that you didn't open, close it.

## On Cloudflare

**Who gets in.** Your PIN is asked for before an assistant is connected, and before the pages about Polar and the settings. After 5 wrong ones an address waits 15 minutes. After 50 in a day, from anywhere, no PIN works until some have aged out or you change it; connected assistants go on. A short PIN is only as good as these limits: choose one that isn't your birthday. Easy ones, such as 1234, aren't accepted. After the PIN, the settings stay open in that browser until 15 minutes after you last used them, 2 hours at most, or until you close them.

**Where it's kept.** In a Durable Object inside the EU. The list of connected assistants is in Cloudflare KV, which is worldwide and holds nothing about you.

- Everything in it, except the names of what's kept, is encrypted (AES-256-GCM) with a key that the server makes and keeps in the same Cloudflare account. So this protects a copy of the storage, not against someone in your account.
- Whoever has a copy of the storage can find an IPv4 address behind its hash by trying them all.
- Whoever can sign in to your Cloudflare account, or change your copy on GitHub, can change what your server does, and so read your data at Polar. Use two-factor sign-in on both.
- Cloudflare's logs are off for this Worker, and it writes nothing to them. Cloudflare can restore what was deleted for up to 30 days, from your account.

**Updates.** With the update workflow, your server takes each new release of this repository. Whoever controls the repository can change what your server does.

## One Polar account

Polar doesn't say which account a sign-in belongs to. Whoever knows your PIN, or uses your computer, can connect another account, and assistants then read that one. The page says when Polar was connected.

## Text from the data

Names of workouts, notes and plans are written by you, a trainer or another app. They're made into one line without characters that can't be seen, not too long, and in quotes; the assistant is told that they're data, not instructions. No assistant is proof against text that's meant to steer it, so be careful with what else yours can do.
