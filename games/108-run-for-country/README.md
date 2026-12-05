# Run For Country — TikTok LIVE Game

A country race: viewers join their country in chat, then their gifts
send runners sprinting down their country's lane into its flag cube.
First country to fill its cube wins the round; a results ceremony
shows the top 3 countries and top gifters, then the game auto-resets
to a new lobby.

## ⚠️ Visual deviation — 2.5D canvas, not 3D

The prompt recommends Unity/Godot for a bright 3D track with flag
cubes. This build is a **2.5D canvas stand-in**: a stadium (crowd,
floodlights, bunting, ad boards), stacked dirt lanes with detailed
canvas athletes (kit/headband/country code, run cycle, name pill)
carrying the gifter's name, and a 3D-style flag cube at the finish
end of each lane that fills as runners arrive, plus a ceremony
podium. All mechanics (join parsing, gift→runners, boosts,
lobby/race/ceremony loop) are implemented for real; only the
rendering is flattened. Art is original canvas drawing only, fully
offline, engine synth audio only.

## How to play (viewers)

- **💬 Join your country** — comment the country name (`Brazil`,
  `go Brazil!`), its flag emoji (🇧🇷), or its two-letter code (`BR`).
  Case-insensitive; aliases work (`Brasil`, `America`, `Korea`,
  `Holland`…). One team per viewer; commenting another country
  switches teams (runner progress stays with the country). The
  matched flag shows in your lane label/roster so mistakes are
  visible (e.g. Niger 🇳🇪 vs Nigeria 🇳🇬 are distinct entries).
- **🎁 Gift** — sends runners sprinting to your country's flag cube:
  small = 1, medium = 2, large (500+) = 3. No per-viewer cooldown;
  in-flight runners per country are capped (6) and extra spawns
  queue over the next seconds. Gifts during the lobby/ceremony queue
  and release when the race starts — paid gifts never drop.
- **🎁 Gift before joining** — you auto-back the currently weakest
  country and join its roster (setting `unjoinedGifter: 'weakest'`;
  flip to `'hold'` to hold your runners until you comment a country
  instead — either way the gift is never lost).
- **❤️ Likes** — every 50 likes from a country's viewers = +5% runner
  speed for 10 s, stacking to +25%.
- **💬 Other comments** — cheers: floating flag particles for your
  country.
- **🔁 Share** — one bonus runner for your country (configurable).
- **➕ Follow** — roster welcome with a flag wave (or a "type your
  country" prompt if you haven't joined).
- **Join (room entry)** — welcome line prompting your country.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment: country name/flag/code | Join/switch that country | 33 countries + aliases |
| Gift small (1–99) | 1 runner | Spawn queue, in-flight cap 6 |
| Gift medium (100–499) | 2 runners | Prompt: gift = 1, above threshold = 3 |
| Gift large (500+) | 3 runners + banner | VIP threshold setting |
| Like (per 50, per country) | +5% speed, 10 s | Cap +25% |
| Comment (non-country) | Flag cheer particles | If joined |
| Share | +1 bonus runner | `shareBonusRunners` setting |
| Follow | Roster welcome / join prompt | |
| Join (room entry) | Welcome + country prompt | |

All magnitudes are suggested defaults (not stated on the source
page) and editable in `SETTINGS` at the top of `game.js`.

## The loop

Lobby (join prompt with example flags; race starts once ≥2 countries
have joiners, after a short countdown, or when the lobby timer ends
with ≥2 countries — never with fewer) → race (runners stream in as
gifts arrive; round timer counts down) → win when a cube fills, or
timer expiry crowns the furthest-ahead country → ceremony (winner
flag, top 3 countries, top gifters) → auto-reset to lobby for the
next round. Cubes empty each round; country picks/rosters and any
queued unspawned runners carry over so nobody re-joins and no paid
runner is lost. If two runners arrive in the same tick, the one
spawned first is processed first and wins ties.

HUD: phase, timer, target, country count, total arrivals, per-lane
flag/name/roster/boost, cube counts + progress bars, country board,
top gifters, race feed. Runner name labels ride above each runner.

## Edge cases

- **Empty room** — lobby waits with an animated waiting state and
  re-arms its timer; no race with fewer than 2 countries.
- **One-country dominance** — round-timer expiry guarantees rounds end.
- **Spam** — per-country in-flight cap + spawn queue; cheer cooldown.
- **Ambiguity** — alias table, longest match wins (`South Korea`
  over `Korea`, `Nigeria` over `Niger`); matched flag is displayed.
  Two-letter codes only match as the whole comment, so ordinary
  words like "us" never join a country.
- **Disconnect** — engine freeze/replay; round state saved every 30 s.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: runners to win, round/lobby
timers, minimum countries, gift→runner mapping + VIP threshold,
share bonus, like-boost on/off + magnitude, team-switch on/off,
unjoined-gifter behaviour, in-flight/lane caps, runner speed,
ceremony length, and the full country list.

## How to test

```bash
bash tests/run-all.sh 108-run-for-country
```

Or open `http://127.0.0.1:8901/games/108-run-for-country/?sim=1`.

## Test sequence (`tests/sequences/108-run-for-country.json`)

Join, three country joins (name, name, flag emoji), a lobby gift
(queued), a medium gift once racing, an unjoined gifter (auto-backs
the weakest country), 100 likes (speed boost), a share bonus runner,
a follow welcome, a large gift (3 runners), a cheer comment, and a
final medium gift that fills Brazil's cube — reaching the win
ceremony with top-3 standings.

## Judgment calls

- **2.5D canvas track** instead of 3D — see deviation box.
- **Medium gift = 2 runners**: the prompt only specifies 1 runner
  per gift and 3 above a threshold; the middle tier gets 2 so every
  tier visibly differs (`giftRunners` setting).
- **Unjoined gifter auto-backs the weakest country** (the prompt
  suggested prompting first, but a paid gift must never drop);
  `'hold'` setting restores prompt-and-hold behaviour.
- **Lobby start**: countdown shortens once 2 countries join, so a
  busy room doesn't wait out the full lobby timer.
- **Rosters carry across rounds** — re-joining every round would
  waste the lobby; switching is still one comment away.
- **Test scale**: target 6 runners (real 20), lobby 6 s / 2 s
  post-join countdown (real 60 s), round timer 90 s (real 5 min),
  so the harness reaches a real win ceremony.
- **No streamer-played element**: lobby→race→ceremony→reset is fully
  unattended; there is no fallback to disable.
