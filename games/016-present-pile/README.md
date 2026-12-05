# Present Pile — TikTok LIVE Game

First-person Christmas collecting game: you are Santa on a snowy field,
gathering a mountain of 100,000 wrapped presents and loading them onto the
sleigh while the chat keeps adding more.

## How to play (viewers)

- **No join needed** — every viewer is in by default. Anyone who sends a
  gift gets their name shown on the present they added.
- **🎁 Gift (any)** — adds presents to the pile: **1 coin = 1 present**
  (stated on the source page). Gift tier also sends a helper:
  - **Small gift** — helper penguin 🐧 (wears the helper's name tag),
    auto-collects for 30 s.
  - **Medium gift** — crane claw 🪝 grabs a burst of 200 presents at once.
  - **Large gift** — fireworks celebration 🎆 (visual + sound only).
- **❤️ Like** — small suction pulse toward the nearest presents: one pulse
  per 10 likes, each pulse collects 15 presents (likes are batched).
- **💬 Comment** — no gameplay effect; the commenter's name rides on a
  floating present.
- **Follow** — one-off burst of +25 presents. **Share** — small burst of
  +10 presents. **Join** — welcome only.

## Game loop

One continuous session: presents sit in a pile on the snow → Santa collects
by hand or vacuums them in with toy blasters → collected presents go onto
the sleigh → presents banked on the sleigh buy better blasters in Santa's
workshop → better tools collect faster → gifts keep adding presents, so the
pile rarely shrinks. No timer, no lose condition — an endless long-stream
grind. Milestone celebrations every 10,000 presents ("Ho ho ho — 50,000!").
At 100,000 collected the finale fires once (fanfare + fireworks), then a
fresh pile auto-starts.

## Workshop upgrades

Banked presents are spent automatically on the next upgrade as soon as the
sleigh can afford it:

| Upgrade | Cost | Bonus |
|---|---|---|
| Toy Blaster Mk II | 500 | +4/s |
| Toy Blaster Mk III | 2,000 | +8/s |
| Turbo Vacuum 3000 | 8,000 | +16/s |
| Mega Sleigh Scoop | 25,000 | +32/s |
| North Pole Hurricane | 60,000 | +64/s |

The upgrade list and costs are settings in `game.js`.

## Performance (500 rapid gifts / ~2,000 presents)

Presents are rendered as cheap canvas rectangles from a **pooled array
capped at 300 visible**. Every present beyond the cap exists only as a
number (the pile counter and a "+N more presents" label). Spawns are
batched at most 120 rendered presents per second; the remainder is queued
numerically, never as DOM nodes. No unbounded DOM is created per gift.

## Edge cases

- **Spam:** gift effects run through the engine action queue; present
  spawning is capped and batched, so a burst of large gifts never freezes
  the frame.
- **Empty room:** Santa keeps collecting at the base rate and a slow
  auto-trickle adds presents, so the counter always moves.
- **Disconnect:** the loop freezes; counter and sleigh state are autosaved
  and restored on reconnect (never reset mid-stream).

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: present target
(default 100,000), gift-to-present rate, helper durations, crane burst,
like-pulse values, workshop upgrade list and costs, visible-present cap,
spawn batch rate, finale length, mute (`TikLive.audio.setMuted(true)` from
the `?sim=1` panel), reset (`TikLive.registerGame` reset, or the Reset
button in the `?sim=1` panel).

## How to test

```bash
bash tests/run-all.sh 016-present-pile
```

Or open `http://127.0.0.1:8901/games/016-present-pile/?sim=1` and use the
simulator panel.

## Test sequence (`tests/sequences/016-present-pile.json`)

Covers: join (no sign-up needed), comment (floating present), likes
(suction pulses), a small gift (penguin helper), a medium gift (crane
claw burst), a large gift (fireworks), follow burst, share burst. The
harness asserts game state changes after the sequence.
