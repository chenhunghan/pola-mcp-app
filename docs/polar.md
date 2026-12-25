# Polar's API v4, as far as it's known

Read on 2026-12-25 from Polar's public pages, and tried the same day by one person with a Polar Ignite 3. Each fact says where it's from:

- **docs**: Polar's [page](https://www.polar.com/polar-api-v4/) or [swagger file](https://www.polar.com/polar-api-v4/swagger.yaml)
- **seen live**: another project wrote that it saw this on a real account, such as [polarfetch](https://github.com/jcaneiro/polarfetch) and [polar-mcp](https://github.com/davidmosiah/polar-mcp)
- **guess**: ours. The list is in [STATUS.md](STATUS.md)

v3 isn't used. A sign-in for both isn't possible: v3's scope beside v4's gave `invalid_scope` ([seen live](https://github.com/the-momentum/open-wearables/pull/1914)).

## Sign-in

- Any Polar Flow user can make a client at `https://admin.polaraccesslink.com` (docs). A client can have several return addresses, compared exactly.
- `GET https://auth.polar.com/oauth/authorize` with `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state` (docs). PKCE isn't mentioned, so it isn't sent.
- `POST https://auth.polar.com/oauth/token`, Basic auth with the client's id and secret, a form with `grant_type=authorization_code`, `code`, `redirect_uri` (docs).
- Renewal: the same address with `grant_type=refresh_token` and `refresh_token` (seen live; the docs name `refresh_token` for the renewal, but not the `grant_type`).
- An access token lasts 12 hours: `expires_in` is 43199 (docs). One project reports about an hour, so the program reads the field.
- `http://localhost` is accepted as a return address ([Polar's own example](https://github.com/polarofficial/accesslink-example-python), for v3).
- An error can go to the client's default return address (docs). With one key for both ways of running, a "no" may then come to the other one (guess). The person starts again.
- No call ends the permission. The person does that at `https://account.polar.com`.

Scopes, only what the tools need: `sleep:read`, `nightly_recharge:read`, `training_sessions:read`, `activity:read`, `continuous_samples:read`, `tests:read`, `temperature_measurement:read`, `training_targets:read`, `sports:read`, `devices:read`.

## Requests

Base `https://www.polaraccesslink.com/v4/data`, `Authorization: Bearer …`, only GET.

- `from` is included, `to` isn't (docs). Activity gave the end day too (seen live), so records of other days are dropped. Sleep refuses `from` = `to` (seen live).
- `features` is repeated: `?features=a&features=b`. With features only one day is allowed (docs), except heart rate.
- Statuses 200, 400, 403 and 500, and 429 over the limit (docs). The program also expects 401. v3's docs have `RateLimit-Reset` with two numbers of seconds, for the short limit and for the day's; whether v4 sends it isn't known. The body of an error has `errorMessage`, which is never shown.
- 3,000 requests in 15 minutes and 100,000 a day for each client (docs).
- On that account the answers for sleep, workouts and devices came as documented. Those of `/nightly-recharge-results`, `/activity/list`, `/temperature-measurements` and `/training-target/calendar-targets` weren't wrapped in the documented names (seen on a real account). How they are isn't known yet: the program finds the list by its records' own fields, and its error names the fields that came.
- Nothing there: an empty list or a missing one (docs), or `{}` (seen live).
- Numbers can come as text: `"28800s"`, `"1200000"` (docs and seen live).
- How far back the data goes isn't stated.

| Path | Dates | Longest range |
| --- | --- | --- |
| `/sleeps` | day | 30 days without features, which gives only the dates. One day with `sleep-result`, `sleep-evaluation`, `sleep-score` |
| `/nightly-recharge-results` | day | 28 days, values included |
| `/training-sessions/list` | date and time without a zone, `2026-12-01T00:00:00` (seen live; the docs show a day) | 90 days without features. One day with `training-load-report`, `laps`, `hill-splits`, `statistics`, `zones`, `pause-times`, `strength-training-results`, `comments` |
| `/activity/list` | day | 90 days without features, which gives only the dates. One day with `samples` |
| `/continuous-samples` | day | 30 days with `heart-rate-samples`. The program asks for one |
| `/tests/list` | day | 90 days without features |
| `/temperature-measurements` | day | 90 days |
| `/training-target/calendar-targets` | day, as `from` and `to` (seen live; the docs say `fromDate`, `toDate`) | not stated. The program asks for at most 31 days |
| `/sports/list` | none | none. A bare list (seen live), `{ "sports": [] }` (docs) |
| `/user-devices` | none | none. One project got a 500 (seen live) |

The fields that are read are in [`src/polar/read.ts`](../src/polar/read.ts), and an imitation of the answers in [`test/emulator/`](../test/emulator).

## What v4 doesn't have

Cardio load status, SleepWise, ready daily totals of steps and active time (steps are summed from samples), and an id of the account.

## Terms

[Polar API agreement](https://www.polar.com/en/legal/polar-api-agreement), the same for v3 and v4. What it means for people is in the [README](../README.md#is-this-allowed). For this program:

- 3.1.1: no data to others without the member's permission. The page says where the data goes before the person connects.
- 3.1.2 to 3.1.6, 5.3: say what's read and stored, and credit Polar. Every answer ends with "Source: Polar Flow."
- 3.3, 8: delete the data when it ends. None is stored, and the sign-in is deleted at once.
- 7.3, 7.4: Polar's name may be used to say what this works with, not as a trademark or in advertising.
