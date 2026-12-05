# Circle Clash — TikTok LIVE Game

A bouncing-circle arena: flags and viewers' photos bounce around
as glossy circles, and every gift makes your circle grow. Biggest
circle rules the arena — the crown marker moves as the lead
changes, and big circles absorb slices of small ones.

## How to play (viewers)

- **💬 Comment (any)** — drop your circle into the arena with your
  name beside it. Comment a **country** (e.g. `Canada`, `Brazil`)
  or a flag emoji and your circle carries that flag; otherwise it
  shows your profile photo/initial. Once per viewer per round;
  arena cap 28, overflow queues for the next round.
- **🎁 Small gift** — your circle grows +5% with a pulse.
- **🎁 Medium gift** — grows +15%.
- **🎁 Large gift** — grows +30% plus a shockwave that bounces
  smaller circles away.
- **❤️ Likes** — every 20 likes = +1% size, batched per viewer.
- **🔁 Share** — +10% growth burst.
- **➕ Follow** — spawn 10% bigger (growth bonus if already in).
- **Join (room entry)** — prompted to comment to drop a circle.

**Absorption rule (on screen):** when a circle at least twice the
size of another touches it, it absorbs 10% of the smaller circle's
size. Nobody is eliminated — small circles floor at a minimum
size. Turn it off with `SETTINGS.absorptionEnabled: false` for the
gentler bounce-only arena.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment (any) | Drops your circle | Country/flag comment sets the flag; cap + queue |
| Gift small (1–99) | +5% size + pulse | Growth cap/s, excess trickles |
| Gift medium (100–499) | +15% size | Queued FIFO |
| Gift large (500+) | +30% + shockwave | Bounces smaller circles away |
| Like (per 20/viewer) | +1% size | Batched; banked if circle-less |
| Share | +10% growth burst | Auto-spawns if needed |
| Follow | Spawns 10% bigger | Bonus growth if already in |
| Join (room entry) | "Comment to drop" prompt | Cosmetic |

All growth amounts are suggested defaults (not stated on the
source page) and editable in `SETTINGS` at the top of `game.js`.

## The round loop

Circles drop in and bounce with soft physics → gifts grow them →
the arena crowds as circles swell and absorption kicks in → the
round timer ends **or** a circle hits the target size (diameter =
50% of arena width, shown as a dashed ghost ring) for an instant
win → biggest circle crowned with a fanfare → results screen →
next round, sizes reset, queued circles drop first. A tie at the
timer goes to overtime by default (`tieMode: 'overtime'`, or
`'shared'` to crown both).

Unattended fallback: 9 AI circles bounce and slowly grow so the
arena is never still, and rounds loop on their own
(`autoRounds: true`; set false to have the streamer start each
round after results). Streamer controls: Crown Now (end round on
current sizes), Next Round, Pause. Gifts never trigger the
fallback.

HUD: round timer, biggest circle + size, leader-size-vs-target
and round-time bars, top-5 rail with flags, top growers, round
wins, arena feed, live crown marker on the leader.

## Edge cases

- **Spam** — growth caps at 45%/second per circle; excess queues
  and trickles in so one gift flood cannot end the round
  instantly, but paid growth is never dropped. Likes batch.
- **Paid gifts never drop** — an unjoined gifter auto-spawns
  (taking over the smallest AI circle at the cap); on a full human
  arena or during results, growth banks and reserves a next-round
  slot.
- **Empty room** — AI circles bounce and grow; rounds crown a
  winner and reset unattended.
- **Tie** — overtime extension (default) or shared crown, setting.
- **Disconnect / pause** — round clock and physics freeze and
  resume; sizes are preserved, wins persist across reloads.

## How to test

```bash
bash tests/run-all.sh 103-circle-clash
```

Or open `http://127.0.0.1:8901/games/103-circle-clash/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/103-circle-clash.json`)

Join prompt, Ava follows in 10% bigger, Liam/Zoe drop flag
circles (Canada/Brazil) and Maya a photo circle, a small gift
grows Liam, Ava's large gift grows + shockwaves, Ava shares for
+10%, Maya's medium gift grows her, Liam's 40 likes add +2%, more
large/medium gifts swell Ava past the target-size ring for the
instant-win crowning ceremony in the screenshot, and Ivy's India
flag comment queues into the next round.

## Judgment calls

- **Win condition**: both prompt options are live — timer *and*
  target-size instant win (`targetWinEnabled` flips the latter
  off). Target is diameter = 50% of arena width, drawn as a ghost
  ring so the goal reads at a glance.
- **Absorption** is on by default (the prompt's suggested rule,
  stated on screen); the gentler bounce-only alternative is the
  `absorptionEnabled` flip. The absorber gains 60% of the slice
  so total arena mass still drains slowly.
- **Flag vs photo**: a country/flag comment wins the circle face;
  otherwise photo/initial. Commenting a country later raises the
  flag on your existing circle.
- **Seeded spawns** (`rngSeed`, mulberry32): same seed = same
  spawn pattern, so the test round is deterministic; the seed
  advances across rounds. `randomizeSeedOnLoad: true` for fresh.
- **Test scale**: round 14 s (real 3 min) — the sequence wins by
  target size before the timer — results 4.5 s (real 10 s),
  overtime 4 s (real 30 s), so the harness reaches a real
  crowning; real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the engine synth
  plays growth pops, absorption pops, crown-change pings and the
  crowning fanfare.

## Deviation from the prompt

The prompt's web/canvas recommendation is followed: top-down
glossy circles with soft bounce physics, flag/photo faces, name +
size tags, a moving crown, shockwave rings and a top-5 rail —
CSS/canvas only, no external assets, fully offline. The camera
stays fixed (no slow zoom-out) so the whole arena and target ring
stay readable at phone size; circle cap is 28 instead of 40 for
the same reason (setting).
