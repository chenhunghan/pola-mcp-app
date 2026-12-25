/**
 * What the pages for connecting Polar say, in both languages, the same on a
 * person's own computer and on Cloudflare. A text that holds HTML is marked
 * "HTML": what's put into those is escaped first.
 */
import type { Language } from "./html.js";
import { ACCOUNT, type Kind } from "./polar/names.js";

export const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const account = link(ACCOUNT, "account.polar.com");

/** What the fields of Polar's own form are called. guess: the form can only be seen by somebody who is signed in. Correct them here */
export const FIELDS = { name: "Name", description: "Description", back: "Redirect URL", id: "Client ID", secret: "Client secret" } as const;
/** What's put into that form. English, since Polar may read it */
export const CLIENT = { name: "My assistant", description: "Reads my own Polar data for my own AI assistant." } as const;

const en = {
  back: "Back",
  next: "Next",
  close: "You can close this page.",
  copy: "Copy",
  copied: "Copied",
  copiedByHand: "I copied it",
  tryAgain: "Try again",
  old: "This page has closed",
  oldMore: "Ask your assistant to connect Polar again, and a new one opens.",
  troubleTitle: "Something went wrong",
  trouble: "Try again in a few minutes.",

  // The key
  keyTitle: "Get your own key from Polar",
  keyWhat: "Polar gives each person their own key. It's free.",
  /** HTML list */
  keySteps: ["Open Polar's page and sign in.", "Make a new client, and copy these there:"],
  keyAll: "Allow all kinds of data that Polar offers there.",
  openPolar: "Open Polar's page",
  haveIt: "I copied my key",
  haveOne: "I made a key before",
  haveOneMore: "Add this address to it on Polar's page:",
  pasteTitle: "Paste them here",
  /** `server`: where this runs */
  pasteWhat: (server: boolean) => `They stay on your ${server ? "server" : "computer"} and never go into a chat.`,
  notAKey: "Copy both from Polar's page once more. They have no spaces.",

  // Polar's own page
  connectTitle: "Connect to Polar",
  connectWhat: "Your assistant will be able to read your sleep, recovery, workouts, activity, heart rate and tests. What it reads goes to the company that runs your assistant.",
  connectKept: "This program stores the sign-in, not your health data.",
  goOn: "Go on to Polar",
  addressError: "Does Polar show an error about the address?",
  addressErrorMore: "Add this address to your key on Polar's page:",
  endedBefore: "Polar has ended the sign-in. Connect again.",

  // How it went
  doneTitle: "Polar is connected",
  notAllowed: (kinds: string) => `You didn't allow: ${kinds}. If you want it, connect again.`,
  doneAsk: "Now ask your assistant:",
  example: "How did I sleep, and am I ready for a workout?",
  doneNext: "One more step: your assistant.",
  connectOne: "Connect an assistant",
  noTitle: "OK, nothing was connected",
  noMore: "You said no on Polar's page.",
  keysTitle: "Polar doesn't know this key",
  keysMore: "Copy the client ID and the client secret once more.",
  enterAgain: "Paste them again",
  lateTitle: "That took too long",
  lateMore: "Polar's answer isn't good any more. Start again.",
  scopeTitle: "Your key isn't allowed to read all of this",
  scopeMore: "On Polar's page, allow all kinds of data for your key. Then try again.",
  silentTitle: "Polar didn't answer",
  silentMore: "Nobody knows whether it worked, so nothing was connected. Start again.",
  busyTitle: "Polar asks to wait",
  busyMore: (time: string) => `Try again after ${time}.`,
  failedTitle: "That didn't work",
  failedMore: "Polar sent back something else than expected. Nothing was connected.",
  nothingTitle: "This was already used, or is too old",
  nothingMore: "Nothing was changed.",

  // When it's connected
  since: (day: string) => `Since ${day}.`,
  refused: "Polar doesn't take your client secret any more. Use a new key.",
  again: "Connect again",
  newKey: "Use another key",
  disconnect: "Disconnect Polar",
  disconnectTitle: "Disconnect Polar?",
  disconnectWhy: "Your assistants can't read your Polar data any more. Your key stays here.",
  delete: "Delete everything",
  deleteTitle: "Delete everything?",
  deleteWhy: (server: boolean) => `The sign-in and your key are deleted from this ${server ? "server" : "computer"}. Your data at Polar stays.`,
  keep: "Keep it",
  disconnected: "Polar is disconnected",
  deleted: "Everything is deleted",
  /** HTML */
  alsoThere: `To end the permission at Polar too, go to ${account}.`,
  kinds: { sleep: "sleep", recharge: "Nightly Recharge", workouts: "workouts", activity: "activity", heart: "heart rate", tests: "tests", temperature: "skin temperature", plan: "planned workouts", sports: "sports", devices: "devices" } satisfies Record<Kind, string> as Record<Kind, string>,
};

const fi: typeof en = {
  back: "Takaisin",
  next: "Jatka",
  close: "Voit sulkea tämän sivun.",
  copy: "Kopioi",
  copied: "Kopioitu",
  copiedByHand: "Kopioin sen",
  tryAgain: "Yritä uudelleen",
  old: "Tämä sivu on sulkeutunut",
  oldMore: "Pyydä avustajaasi yhdistämään Polar uudelleen, niin uusi sivu avautuu.",
  troubleTitle: "Jokin meni vikaan",
  trouble: "Yritä uudelleen muutaman minuutin kuluttua.",

  keyTitle: "Hanki oma avain Polarilta",
  keyWhat: "Polar antaa jokaiselle oman avaimen. Se on ilmainen.",
  keySteps: ["Avaa Polarin sivu ja kirjaudu sisään.", "Luo uusi asiakas (client) ja kopioi sinne nämä:"],
  keyAll: "Salli kaikki tiedot, joita Polar siellä tarjoaa.",
  openPolar: "Avaa Polarin sivu",
  haveIt: "Kopioin avaimeni",
  haveOne: "Tein avaimen jo aiemmin",
  haveOneMore: "Lisää siihen tämä osoite Polarin sivulla:",
  pasteTitle: "Liitä ne tähän",
  pasteWhat: (server) => `Ne pysyvät ${server ? "palvelimellasi" : "tietokoneellasi"} eivätkä koskaan mene keskusteluun.`,
  notAKey: "Kopioi molemmat uudelleen Polarin sivulta. Niissä ei ole välilyöntejä.",

  connectTitle: "Yhdistä Polariin",
  connectWhat: "Avustajasi voi sitten lukea unesi, palautumisesi, harjoituksesi, aktiivisuutesi, sykkeesi ja testisi. Se, mitä se lukee, menee yritykselle, jonka avustaja se on.",
  connectKept: "Tämä ohjelma tallentaa kirjautumisen, ei terveystietojasi.",
  goOn: "Jatka Polariin",
  addressError: "Näyttääkö Polar virheen osoitteesta?",
  addressErrorMore: "Lisää tämä osoite avaimeesi Polarin sivulla:",
  endedBefore: "Polar on päättänyt kirjautumisen. Yhdistä uudelleen.",

  doneTitle: "Polar on yhdistetty",
  notAllowed: (kinds) => `Et sallinut näitä: ${kinds}. Jos haluat ne mukaan, yhdistä uudelleen.`,
  doneAsk: "Kysy nyt avustajaltasi:",
  example: "Miten nukuin, ja olenko valmis treeniin?",
  doneNext: "Vielä yksi vaihe: avustajasi.",
  connectOne: "Yhdistä avustaja",
  noTitle: "Selvä, mitään ei yhdistetty",
  noMore: "Et antanut lupaa Polarin sivulla.",
  keysTitle: "Polar ei tunne tätä avainta",
  keysMore: "Kopioi Client ID ja Client secret uudelleen.",
  enterAgain: "Liitä ne uudelleen",
  lateTitle: "Siinä kesti liian kauan",
  lateMore: "Polarin vastaus ei enää kelpaa. Aloita alusta.",
  scopeTitle: "Avaimesi ei saa lukea kaikkea tätä",
  scopeMore: "Salli avaimellesi kaikki tiedot Polarin sivulla. Yritä sitten uudelleen.",
  silentTitle: "Polar ei vastannut",
  silentMore: "Kukaan ei tiedä, onnistuiko se, joten mitään ei yhdistetty. Aloita alusta.",
  busyTitle: "Polar pyytää odottamaan",
  busyMore: (time) => `Yritä uudelleen kello ${time} jälkeen.`,
  failedTitle: "Se ei onnistunut",
  failedMore: "Polar lähetti jotain muuta kuin piti. Mitään ei yhdistetty.",
  nothingTitle: "Tämä on jo käytetty tai liian vanha",
  nothingMore: "Mitään ei muutettu.",

  since: (day) => `Alkaen ${day}.`,
  refused: "Client secret ei enää kelpaa Polarille. Käytä uutta avainta.",
  again: "Yhdistä uudelleen",
  newKey: "Käytä toista avainta",
  disconnect: "Katkaise yhteys Polariin",
  disconnectTitle: "Katkaistaanko yhteys Polariin?",
  disconnectWhy: "Avustajasi eivät enää voi lukea Polar-tietojasi. Avaimesi jää tänne.",
  delete: "Poista kaikki",
  deleteTitle: "Poistetaanko kaikki?",
  deleteWhy: (server) => `Kirjautuminen ja avaimesi poistetaan tältä ${server ? "palvelimelta" : "tietokoneelta"}. Tietosi pysyvät Polarilla.`,
  keep: "Säilytä",
  disconnected: "Yhteys Polariin on katkaistu",
  deleted: "Kaikki on poistettu",
  alsoThere: `Lopeta lupa myös Polarilla: ${account}.`,
  kinds: { sleep: "uni", recharge: "Nightly Recharge", workouts: "harjoitukset", activity: "aktiivisuus", heart: "syke", tests: "testit", temperature: "ihon lämpötila", plan: "suunnitellut harjoitukset", sports: "lajit", devices: "laitteet" },
};

export const POLAR_WORDS: Record<Language, typeof en> = { en, fi };
