# Ocean Pump — TikTok LIVE Game

A first-person tropical cove: pump 10,000,000 litres dry with a hand pump
while the chat sends help — or a giant red Kraken. Reach 0 litres to win
the cove; a fresh 10-million-litre cove refills.

## How to play (viewers)

- **💬 Comment (any text)** — drops a floating buoy with your name into
  the cove. One buoy per viewer per 60 s.
- **💬 Comment "kraken" or 🦑** — summons the Kraken early (once a
  minute). A summoned Kraken must be harpooned by hand — banked harpoons
  do not cover it.
- **🎁 Gift — small**: alternates between two opposite jobs:
  1st small gift = a **drain pump** (extra pump for 20 s);
  2nd = **rain** (+50,000 litres); 3rd = drain pump again, and so on.
- **🎁 Gift — medium**: cycles in order — **pump boat** (pumps for 30 s)
  → **storm** (+200,000 litres) → **jail cage** (hand pump locked for
  10 s; gift pumps keep working) → pump boat again, and so on.
- **🎁 Gift — large, calm water**: alternates **whirlpool drain**
  (−250,000 litres at once) / **lucky wheel** spin, and banks one
  harpoon (see below).
- **🎁 Gift — large, Kraken countdown running**: a **harpoon** — drives
  the Kraken off immediately.
- **❤️ Like** — each like = +1 pumping power for 0.5 s.
- **Follow** — a splash bonus (−10,000 litres). **Share** — a wave
  animation. **Join** — welcome only.

## The Kraken

- Appears on a schedule: every 3–6 minutes at random, with a 60-second
  countdown ring on screen and a red banner.
- A **large gift during the countdown** is a harpoon and drives it off.
- If the countdown hits 0 with no harpoon, the Kraken splashes
  **+500,000 litres** back in and swims off — a setback, not a game
  over. The penalty applies exactly once per appearance.
- **Banked harpoons:** a large gift in calm water banks one harpoon
  (cap 3, shown at the top). When a *scheduled* Kraken surfaces while a
  harpoon is banked, it is spent automatically and the Kraken is driven
  off the moment it appears — no countdown, no penalty. A harpoon gift
  is never wasted on calm water.

## Lucky wheel prizes

The wheel prize table is a setting in `game.js` (`wheelPrizes`,
weights are relative):

| Prize | Weight | Effect |
|---|---|---|
| Extra pump | 4 | An extra pump for 20 s |
| Instant drain | 3 | −100,000 litres at once |
| Golden buoy | 2 | Cosmetic: a golden buoy + golden-hour sky for 30 s |

## Jail, win, empty room

- Jail cages the hand pump only: base pumping and like power stop, but
  drain pumps, the pump boat and wheel pumps keep working, so the chat
  can still save a run during a Kraken countdown.
- 0 litres → win screen (cove time, top 3 helpers, top 3 saboteurs),
  then a fresh 10,000,000-litre cove.
- Empty room: the hand pump keeps working slowly, so litres always fall
  and a cove always finishes. The water level visibly drops as the
  counter falls.
- Disconnect freezes pumping; litres persist 5 minutes across reloads.

## Why one tier does two opposite jobs

The source page lists both help gifts (drain pump, pump boat,
whirlpool, lucky wheel, harpoon) and sabotage gifts (rain, storm, jail)
without assigning them to tiers, so one tier has to carry both sides —
the batch-1 pattern from Gold Magnet (007), where a medium gift
alternates lightning / jail. Alternating (small, large) and cycling
(medium) keeps both jobs firing, and the feed always names which job
just fired.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: starting litres,
pump rates, like → power value, gift-tier mapping and durations,
Kraken interval / countdown / penalty, lucky-wheel prize table, jail
duration, mute (`TikLive.audio.setMuted(true)` from the `?sim=1` panel).

## How to test

```bash
bash tests/run-all.sh 012-ocean-pump
```

Or open `http://127.0.0.1:8901/games/012-ocean-pump/?sim=1` and use the
simulator panel.

**Win path:** `?litres=N` overrides the starting litres at boot, and
`?kraken=N` makes the first Kraken surface N seconds after load.
Verify manually: open `.../games/012-ocean-pump/?litres=30000&kraken=5&sim=1`,
run the demo sequence, and watch the Kraken appear, the harpoon drive
it off, litres hit 0, and the next cove refill.

## Test sequence (`tests/sequences/012-ocean-pump.json`)

Covers: join, first comment (named buoy), likes (pump boost), two small
gifts (drain pump, then rain — the alternation), three medium gifts
(pump boat, storm, jail cage — the full cycle), a large gift in calm
water (whirlpool + banked harpoon), a "kraken" comment (summon), a large
gift during the countdown (harpoon drives it off), share, and follow
(splash bonus). The harness asserts game state changes after the
sequence.
