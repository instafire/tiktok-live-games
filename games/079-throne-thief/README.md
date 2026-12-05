# Throne Thief — TikTok LIVE Game

A "red light, green light" sneak game: a pompous king walks to his
throne while viewers creep up the red carpet behind him as hooded
thieves for their country. Freeze when he turns — move while he is
looking and you are caught. First thief to the throne bonks past him,
grabs the crown for their country, and a new round begins. First
country to 3 crowns wins the match.

## How to play (viewers)

- **💬 Comment your country** (name or flag emoji, e.g. `Canada` /
  🇨🇦) — join as a thief for that country and take your first step.
  **💬 `ME`** joins without a country. Pin "TYPE YOUR COUNTRY TO
  SNEAK". One thief per viewer; repeat join comments do nothing.
- **💬 Any comment** — your thief takes one sneak-step forward, but
  only safely while the king faces away. Stepping during a
  "HE'S LOOKING" phase gets you **caught** and sent back to the
  start (setting: reset vs elimination for the round).
- **❤️ Likes** — every 10 likes from a viewer nudges that viewer's
  own thief one step (setting `likeMode: 'country'` instead nudges
  every thief of the liker's country).
- **🎁 Gifts** — small = dash 2 steps; medium = rubber-chicken bonk
  that stuns the king for 3s (he cannot turn; 10s global cooldown,
  a bonk on cooldown dashes instead so the gift still does
  something); large = speed burst of 4 steps plus a 5s smoke screen
  that hides all movement, even during a look.
- **🔁 Share** — one free step (10s per-viewer cooldown).
- **➕ Follow** — drop in at the front of the pack with a gold hood.
- **Join** — prompt to type a country.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment country / flag / `ME` | Join thief + 1 step | Repeat join = no-op |
| Comment (any, joined) | +1 step | Caught if king is looking (no smoke/stun) |
| Like (per 10) | +1 step, liker's thief | `likeMode` can flip to country-wide |
| Gift small (1–99) | Dash +2 steps | Caught if moving during a look |
| Gift medium (100–499) | 🐔 Bonk — king stunned 3s | 10s global cooldown; on cooldown = dash |
| Gift large (500+) | Burst +4 steps + 🌫️ smoke 5s | Smoke hides movement during looks |
| Share | +1 step | 10s per-viewer cooldown |
| Follow | Spawn at front, gold hood | Existing thief just gets the gold hood |
| Join (room entry) | — | "TYPE YOUR COUNTRY" prompt |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The round loop

The king walks with his back to the crowd (SNEAK banner), then turns
at random intervals (suggested every 4–8s) for a 2–3s look
(full-width flashing "HE'S LOOKING — FREEZE!!" banner, king's face
zooms in). Thieves who move during the look are caught instantly —
the phase is one authoritative timer, so chat latency cannot desync
it. A bonk stun pauses the turn timer; smoke makes movement safe
through a look. Reaching step 12 steals the crown: celebration with
the country crown standings, then thieves reset to the carpet start
(countries and crown counts persist) and the king walks again.
First country to 3 crowns wins the match and crown counts reset.

HUD: phase indicator (SNEAK / FREEZE / STUNNED / SMOKE / CROWN),
round, thief count, leader, last-caught banner, leader
distance-to-throne progress bar, crowns-by-country leaderboard and
the sneak feed.

## Edge cases

- **Spam** — per-viewer step rate limit (1s on a real stream),
  one thief per viewer, repeat joins ignored, bonk global cooldown,
  share cooldown.
- **Empty room** — AI thieves (🤖) creep in for Canada/Brazil/Japan
  if nobody has joined; they freeze during looks and stop stepping
  once 3+ humans are playing, so the king still walks.
- **Tie** — two thieves reaching the throne in the same second: the
  earlier processed step steals the crown and ends the round; the
  other keeps their steps into the celebration standings.
- **Disconnect** — king phase, stun and smoke timers freeze; round
  and crown counts persist and restore.
- **Gift from an unjoined viewer** — they auto-join (country parsed
  from their comment text if present) so a paid gift always acts.
  Same for share/follow.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keywords, country
list, steps to throne, steps per comment/gift tier, step cooldown,
likes-per-step and like mode, bonk stun/cooldown, smoke duration,
king turn interval range and look duration, caught penalty
(reset/eliminate), crowns to win the match, bot thieves.

## How to test

```bash
bash tests/run-all.sh 079-throne-thief
```

Or open `http://127.0.0.1:8901/games/079-throne-thief/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/079-throne-thief.json`)

Join prompt, country joins (Canada/USA/Brazil) plus a `ME` join, a
repeat `Canada` no-op, a sneak step, a deliberate step during the
king's look (Liam is caught and reset), a medium-gift chicken bonk
(king stunned), small-gift dash, large-gift burst + smoke, share
step, follow front-spawn, likes step, a plain comment, and two
final steps that steal the crown for Canada — the screenshot shows
the crown celebration.

## Judgment calls

- **Join flow / gift table / timings** are not stated on the source
  page; the prompt's suggested defaults are implemented as editable
  settings.
- **Likes** nudge the liker's own thief (the prompt offered own vs
  most-liked country); `likeMode: 'country'` flips it.
- **Caught penalty** defaults to reset-to-start;
  `caughtPenalty: 'eliminate'` removes the thief for the round.
- **Test scale**: sneak window 3.2–3.6s (real: 4–8s), look 1.8s
  (real: 2–3s) and step cooldown 450ms (real: 1s) so the harness
  genuinely triggers a catch, a bonk and a crown steal; real values
  are in the settings comments.
- **Bonk on cooldown** dashes instead of doing nothing, so a paid
  gift always has a visible effect.
- **Music**: no audio files ship (offline rule); the engine synth
  plays sneak pops, a thud sting when the king turns, a bonk squeak,
  a sad slide for catches and a fanfare for the crown.

## Deviation from the prompt

The prompt suggests a 3D throne room (Unity/Godot, camera behind
the thieves, cut to the king's face). This build is a **canvas
stand-in** in the same spirit: layered throne room (stained-glass
windows, banners, torch columns, armor statues, treasure chests),
perspective red carpet with step stripes, gold throne with a
floating crown, a detailed king who walks away / turns angry and
points / wobbles stunned with circling stars / clutches his head
when the crown is stolen, hooded thieves with masks, loot sacks
and tiptoe animation creeping up the carpet (freeze sweat-drops,
caught bursts, gold hood for followers), a rubber chicken that
flies in on a bonk, rolling smoke, confetti and a crown-steal
celebration — original canvas art, no external assets, fully
offline.
