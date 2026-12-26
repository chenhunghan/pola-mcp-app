# Status

**Built from documents, tested against an imitation. Tried by one person, with a Polar Ignite 3, on 25 December 2026, with 0.1.2:**

- **Seen with data:** signing in, devices, sleep, workouts, Nightly Recharge, activity with steps, and skin temperature.
- **Answered, without data:** planned workouts ("none", which was right), heart rate and tests.
- **All 17 kinds of data were granted** with 0.2.1, after connecting again.
- **Not tried yet,** all of it since 0.2: the diary, saved workouts and routes, single beats, when the watch was worn, asleep or awake, the settings, sport profiles, subscription, syncs and faults, and the details of a night, a workout and a Nightly Recharge that came with them.

Polar wraps some lists otherwise than documented. Since 0.1.2 the program finds them by their records' fields, which works on the real service. How exactly they're wrapped isn't known.

## Guesses

The program is right whichever way each turns out, or says that it isn't sure. `npm run probe` looks at most of them, on the computer of someone with a Polar watch, and prints no health value.

| # | Guess | How the program is careful | What the probe looks at |
| --- | --- | --- | --- |
| 1 | A refresh token may change at each use | Saves what comes, keeps the old one otherwise | Renews once: same or new, and how long the access token lasts |
| 2 | How long a refresh token lives | Says "connect again" when it ends | Can't be asked. Note here when one ended |
| 3 | An old refresh token still works after a lost answer | Tries it again once, 5 minutes later | Not tested: it could end the sign-in |
| 4 | The person can leave out some kinds of data | Compares what was asked for with what was granted | Is `scope` there, and how many of ours |
| 5 | Workouts need a date and time, the others a day | Sends what was seen live | Both forms, status only |
| 6 | The end day is sometimes included | Drops other days itself | For each path: yes or no |
| 7 | Planned workouts take `from` and `to` | As seen live | Both names |
| 8 | How far back the data goes | Doesn't promise it | Records or none, a year at a time |
| 9 | Nightly Recharge's intervals are in milliseconds, as documented | Shows only plausible results | In the plausible range: yes or no |
| 10 | `trainingLoad` is Polar's cardio load | Calls it "training load" | Equal to `cardioLoad`: always, sometimes, never |
| 11 | Tests hold their results without features | Says "result not given" otherwise | Fields there: yes or no |
| 12 | Two devices on one day count the same steps. For one device it's settled: over a whole day the sum of the samples was exactly the number in the Flow app (seen on a real account) | Adds them up for each device alone, and never together | Two devices on one day: yes or no |
| 13 | A kind of activity lasts until the next change | Counts it only until the last sample | Order and gaps, yes or no |
| 14 | The list of devices answers | Works without it | Status |
| 15 | What a 401, 403 and 429 look like | Reads only the status | Not provoked |
| 16 | What the fields on Polar's form are called, that it takes several addresses, and `localhost` | The names are in one place, `FIELDS` in `src/words.ts`, from guides of other projects. The form asks for an organization, also from a private person (told by the first user) | The person reads them while making the client |
| 17 | Single beats: the times are elapsed milliseconds since midnight, go up, and one follows another when the gap between them fits. A day fits in 20 MB | Pairs only beats that fit, says how many good ones there were, and says "too few" otherwise | Order, and whether most beats are good |
| 18 | The diary wants a date and time, as workouts do (seen live by another project) | Sends that | Both forms, status only |
| 19 | The last state of being asleep or awake holds until midnight on a day that's over | Gives today's no end. A change that can't be read ends what was known before it, and is said. A first change without a time counts as the start, since Polar leaves out some zeros | Names of the fields |
| 20 | A key that doesn't allow the newer kinds gets `invalid_scope`, fewer kinds, or Polar's own error page | Offers to go on with the ten basic kinds in each case. A sign-in from before stays as it is | How many of ours were allowed |
| 21 | `original-sleep-result`, `samples` of Nightly Recharge and `test-results` are taken as documented | When Polar gives no answer that can be used, asks again without them, and says so. Not after a 401 or a 429 | Not asked |
| 22 | The three logs come in pages, in an order that isn't said | Reads 5 pages, and says when there are more | Names of the fields |
| 23 | A day of 100,000 beats (12 MB) can be computed on Cloudflare's free plan, which allows 10 ms of computing | One pass over the beats. On a Mac it took 12 to 27 ms, 8 to 11 of them only to read the JSON, which can't be avoided. **Unproven on Cloudflare:** a very full day may be cut off there. A shorter stretch doesn't help, since Polar gives whole days | Not asked |
| 24 | A record of wearing is found by the day it began | Asks for 14 days before the first one too | Names of the fields |
| 25 | `CRASH_TEST` isn't a fault of the watch | Tells it apart from the crashes | Not asked |

Also guessed: a night that the person corrected is one whose start or end was moved (trim offsets that aren't 0).

After a probe: correct the imitation, [polar.md](polar.md) and this table, and change "guess" to "seen on a real account" with the date.

Our own choices: a sleep within one calendar day and under 5 hours is told as outside the night when it ended the day before the one that Polar counts it to, or lies between 9:00 and 22:00. It isn't in the averages. A longer one is told as the night, since some people sleep by day. While today's night is missing, the activity from midnight to noon says whether the person slept. RMSSD leaves out beats with movement, without skin contact, sent late or with a possible error over 30 ms, and needs 30 pairs. A beat without a possible error is used, and the answer says how many there were. A climb of a route counts changes of 3 m or more in its points' heights.

## Not there

23 of the 25 calls are used. Not:

- `/user/profile-picture`: a picture. An assistant that answers in text has nothing to say from it, and it shows who the person is.
- `/hello`: always the same greeting, and nothing about the person. Whether Polar answers shows in every other call.

Left out of the answers that are used:

- Name, email, phone, address, birthday, sex, motto, consents and clubs, on purpose. Where a route goes and what it's called, too.
- The unit isn't documented: the daily activity goal (`minDailyMetGoal`), the weekly recovery time, the account's maximum aerobic speed, how long automatic laps are, and minimum, average and maximum of speed in a workout.
- `physical-info` of a workout and `physical-information` of a day: the settings and the diary have the same values.
- Samples and the route of a workout: long lists, and places.
- Cardio load status and SleepWise: only in v3, which would need a second sign-in.
