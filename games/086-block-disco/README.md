# Block Disco — TikTok LIVE Game

Two modes in one: a giant voxel dance party, or a nightclub
where gifts buy seats up to the King's throne and waiters bring
flaming orders. A party-energy meter fills with chat activity and
triggers THE DROP (lights, lasers, confetti) at 100%. No rounds —
the party runs until the streamer ends it.

## The two modes

- **Mode A — Voxel party** (default): glowing cube dance floor,
  voxel dancers with cube heads carrying each viewer's circular
  profile photo, disco ball, sweeping lasers, colour-pulsing
  floor tiles.
- **Mode B — Nightclub**: warm club scene, bar stools and VIP
  tables as seat chips, waiters carrying 🔥🍾 flaming orders to
  VIP tables, raised throne at the back.
- **Switching**: streamer setting `defaultMode`, plus live switch
  with the **`M` key** or the on-screen 🔀 button. Dancers, seats,
  throne and energy carry across the switch. The seat ladder and
  throne work in both modes, so a large gift always matters.

## How to play (viewers)

- **💬 Comment `DANCE` or `ME`** (any comment also works) — join
  the floor as a dancer with your name and photo. Pin "TYPE DANCE
  TO JOIN THE FLOOR".
- **💬 Any comment** (once in) — your dancer busts a move (spin,
  robot, wave…); comments with a dance word (`dance`, `disco`,
  `party`, `groove`) make them dance for 10 seconds.
- **❤️ Likes** — each batch of 20 likes raises party energy and
  makes the whole floor pulse.
- **🎁 Gifts buy the seat ladder** — small = 🪑 bar stool with
  spotlight; medium = 🛋️ VIP table with a waiter bringing a
  🔥🍾 flaming order; large = 👑 the King's throne — a bigger
  gift dethrones the current holder.
- **🔁 Share** — join the floor with a ✨ glow effect.
- **➕ Follow** — ⭐ front-row spot.
- **Join** — prompt to type the join word.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `DANCE`/`ME`/any | Join floor + dance move | Cap 40 dancers shown |
| Comment (joined) | 🕺 Dance move; dance word = 10s dance | Per-viewer rate limit |
| Like (per 20) | ⚡ +10 energy, floor pulses | |
| Gift small (1–99) | 🪑 Bar stool + spotlight, ⚡+12 | |
| Gift medium (100–499) | 🛋️ VIP table + 🔥 flaming order, ⚡+20 | |
| Gift large (500+) | 👑 Throne challenge, ⚡+30 | Bigger gift dethrones |
| Share | ✨ Glow join, ⚡+8 | 10s per-viewer cooldown |
| Follow | ⭐ Front row, ⚡+8 | |
| Join (room entry) | — | "TYPE DANCE" prompt |
| Streamer `M` / button | Switch voxel ⇄ nightclub | Live, state carries over |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`.

## The party loop

Viewers join the floor → comments, likes and gifts raise the
energy meter → at 100% THE DROP fires (confetti burst, banner,
everyone dances, meter resets with overflow carried) → throne
challenges resolve as large gifts land, with a throne card
spotlighting the current king/queen → repeat. Energy target is
reachable in normal chat flow, so drops punctuate the session.

HUD: mode, energy %, dancer count, current king, drop count,
energy progress bar, throne card with challenger queue, seat
chips, top seat-holders leaderboard and the party feed.

## Throne rules

- The throne is held by the largest large gift so far; a **bigger**
  gift dethrones. **Tie**: equal value goes to the earlier holder
  (a matching challenge falls short and takes a VIP table).
- Throne changes are rate-limited (cooldown); challengers during
  the cooldown **queue visibly**, sorted larger value first, then
  earlier, and resolve when the cooldown expires.
- The dethroned king drops to a VIP table. The sitting king
  gifting again tops up their throne value.

## Edge cases

- **Empty room** — AI dancers (🤖) fill the floor and energy
  drifts slowly so the party never looks dead.
- **Spam** — dance-move rate limit per viewer, throne-change
  cooldown with visible challenger queue, dancer cap.
- **Tie** — two throne gifts in the same second: larger value
  wins, equal values go to the earlier timestamp/holder.
- **Disconnect** — timers freeze; mode, king, throne changes and
  drop count persist and restore.
- **Gift from an unjoined viewer** — they join the floor, then
  the seat/throne effect fires. A paid gift always does something.

## Settings

Edit `SETTINGS` at the top of `game.js`: default mode, join/dance
words, dancer cap, energy target and per-input energy, drop
length, dance duration, throne cooldown, waiter duration, AI
dancers and idle energy drift.

## How to test

```bash
bash tests/run-all.sh 086-block-disco
```

Or open `http://127.0.0.1:8901/games/086-block-disco/?sim=1`, use
the simulator panel, and press `M` to flip between modes.

## Test sequence (`tests/sequences/086-block-disco.json`)

Join prompt, floor joins by both keywords plus dance-word
comments, 20-like energy pulse, small-gift bar stool, medium-gift
VIP table with flaming order, share glow join, follow front row,
large gift (999) crowning the first king and pushing energy past
100% so THE DROP fires, another like batch, a bigger large gift
(1500) queueing as throne challenger during the cooldown and
dethroning when it expires, and closing dance comments. The
screenshot shows the voxel floor with the new king on the throne.

## Judgment calls

- **Join flow / magnitudes / structure** are not stated on the
  source page; the prompt's suggested defaults are implemented as
  editable settings.
- **Throne in both modes**: the prompt puts the throne in
  nightclub mode and the energy drop in voxel mode; here both
  systems run in both modes (only the scene dressing changes), so
  a gift is never wasted after a mode switch.
- **Test scale**: throne cooldown 2.5s (real: 10s) so the harness
  sees a queued challenger actually dethrone; energy gains are
  sized so the sequence genuinely fires a drop. Real values are
  in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays move beeps, seat chimes, throne fanfares and the drop.

## Deviation from the prompt

The prompt suggests Unity/Godot 3D: instanced voxel cubes in
Mode A and **realistic-looking 3D people** in Mode B. This build
is a **CSS/emoji stand-in** in the same spirit: a perspective
glowing-tile floor, cube-bodied dancers with photo faces, disco
ball and lasers in voxel mode; in nightclub mode the people are
emoji-bodied stand-ins (🕺/🥂/🤴) with photo heads at bar stools
and VIP tables with flaming-order waiters — not real-looking
humans. No external assets, fully offline.
