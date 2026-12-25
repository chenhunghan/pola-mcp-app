# Status

**Built from documents, tested against an imitation. Tried by one person, with a Polar Ignite 3, on 25 December 2026:** signing in, sleep, workouts and the device work. Nightly Recharge, activity, temperature and planned workouts came in another form than documented; since 0.1.2 the program finds them by their fields, which hasn't been tried yet. Heart rate and tests had no data.

## Guesses

The program is right whichever way each turns out, or says that it isn't sure. `npm run probe` looks at most of them, on the computer of someone with a Polar watch, and prints no health value.

| # | Guess | How the program is careful | What the probe looks at |
| --- | --- | --- | --- |
| 1 | A refresh token may change at each use | Saves what comes, keeps the old one otherwise | Renews once: same or new, and how long the access token lasts |
| 2 | How long a refresh token lives | Says "connect again" when it ends | Can't be asked. Note here when one ended |
| 3 | An old refresh token still works after a lost answer | Tries it again once, 5 minutes later | Not tested: it could end the sign-in |
| 4 | The person can leave out some kinds of data | Compares what was granted | Is `scope` there, and how many of ours |
| 5 | Workouts need a date and time, the others a day | Sends what was seen live | Both forms, status only |
| 6 | The end day is sometimes included | Drops other days itself | For each path: yes or no |
| 7 | Planned workouts take `from` and `to` | As seen live | Both names |
| 8 | How far back the data goes | Doesn't promise it | Records or none, a year at a time |
| 9 | Nightly Recharge's intervals are in milliseconds | Shows only plausible results | In the plausible range: yes or no |
| 10 | `trainingLoad` is Polar's cardio load | Calls it "training load" | Equal to `cardioLoad`: always, sometimes, never |
| 11 | Tests hold their results without features | Says "result not given" otherwise | Fields there: yes or no |
| 12 | Steps are the sum of the samples | Adds them up, for each device alone | Two devices on one day: yes or no. The person compares a day with Flow |
| 13 | A kind of activity lasts until the next change | Counts it only until the last sample | Order and gaps, yes or no |
| 14 | The list of devices answers | Works without it | Status |
| 15 | What a 401, 403 and 429 look like | Reads only the status | Not provoked |
| 16 | What the fields on Polar's form are called, that it takes several addresses, and `localhost` | The names are in one place, `FIELDS` in `src/words.ts`, from guides of other projects. The form asks for an organization, also from a private person (told by the first user) | The person reads them while making the client |

Also guessed: a night that the person corrected is one whose start or end was moved (trim offsets that aren't 0).

After a probe: correct the imitation, [polar.md](polar.md) and this table, and change "guess" to "seen on a real account" with the date.

## Not there

- How the person felt about a workout: the scale isn't documented.
- The result of an RR recording, and the units in a workout's `statistics`.
- Routes and other samples of a workout.
- Cardio load status and SleepWise: only in v3, which would need a second sign-in.
