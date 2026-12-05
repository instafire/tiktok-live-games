# Fishing Pond — TikTok LIVE Game

A calm village fishing pond where viewers sit on the dock with a rod
(name + photo above their seat) and every gift catches one fish —
from small fry to a whale shark — with the ranking counted in total
kilos. No elimination: continuous catch-and-rank rounds end with a
top-3 + biggest-fish ceremony, then kilos reset for the next round.

## How to play (viewers)

- **💬 Comment `ME` or `FISH`** — take a seat on the dock with your
  own rod. One seat per viewer; repeat comments do nothing while
  seated. The exact keyword is not stated on the source page; these
  are the suggested defaults, shown on screen. Seats are capped
  (12 visible); extra viewers join a waiting list shown by name and
  are promoted into free seats next round.
- **🎁 Every gift catches one fish** — species and randomised weight
  in the tier's range (table below), with a reel-in animation and a
  last-catch card showing who caught what and how heavy.
- **❤️ Likes** — every 10 likes gives the liker's rod a nibble: a
  tug animation, a ripple, and +0.1 kg bait credit (setting; can be
  set to 0 for animation only, or nibbles switched off entirely).
- **🔁 Share / ➕ Follow** — one free small catch.
- **Join** — a ripple and welcome flash (cosmetic).

## Input → action table

| Input | Catch | Weight range | Notes |
|---|---|---|---|
| Gift small (1–99) | 🐟 Sardine, Perch, Bluegill, Trout Fry, Minnow | 0.5–2 kg | Quick reel-in |
| Gift medium (100–499) | 🐠 Bass, Carp, Pike, Catfish, Rainbow Trout | 3–15 kg | Bigger splash |
| Gift large (500+) | 🦈 Tuna, Marlin, Stingray, Giant Grouper | 20–100 kg | Dramatic reel-in + spotlight; 12% chance of a 🐋 Whale Shark at 85–100 kg |
| Share | free small catch | 0.5–2 kg | 10s per-viewer cooldown |
| Follow | free small catch | 0.5–2 kg | — |
| Like (per 10) | nibble | +0.1 kg bait credit | Seated likers only; others ripple the pond |
| Join (room entry) | — | — | Ripple + welcome flash |

Weights are randomised within each range (0.1 kg steps) and added
live to the angler's kilos, the round total and the leaderboard,
which also shows each angler's biggest fish.

## The round loop

Seating is ongoing; fishing is continuous — gifts trigger catches
immediately, with reel-in animations queued at a maximum of 3
concurrent so a gift flood stays readable (queue length shown in
the HUD line). The round timer (10 minutes on a real stream) starts
at the first seat. At round end the ceremony crowns the top 3 by
kilos and spotlights the biggest single fish of the round, then
kilos reset (`kilosResetPerRound`) and a new round begins — seats
persist, the waiting list promotes into free seats. Between catches
the pond stays alive with idle ripples, jumping fish and bobbing
rods/bobbers.

## Edge cases

- **Spam** — likes batched per viewer, one seat per viewer, repeat
  seat comments ignored, catches queued (max 3 concurrent reels),
  share cooldown.
- **Empty room** — bot anglers (🤖) take dock seats if nobody has
  joined and make occasional small catches while fewer than 3 humans
  are seated, so the pond moves; they rank like anyone but only
  ever catch small fish.
- **Tie** — equal kilos go to the viewer with the single biggest
  fish, then to the earlier catch.
- **Disconnect** — the round timer freezes; round number, rounds
  completed and session kilos are saved and restored.
- **Gift from an unseated viewer** — they are seated automatically
  (or wait-listed if the dock is full, with kilos still counted) so
  a paid gift always catches. Same for follow/share free catches.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keywords, seat cap,
round length, ceremony length, kilos-reset on/off, the full
gift→catch table (weight ranges, species lists, icons), whale-shark
chance and minimum weight, reel-in length, max concurrent reels,
like-nibble on/off, likes-per-nibble and bait credit, bot anglers.

## How to test

```bash
bash tests/run-all.sh 070-fishing-pond
```

Or open `http://127.0.0.1:8901/games/070-fishing-pond/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/070-fishing-pond.json`)

Join ripple, dock seats by both keywords (`ME` and `FISH`), a repeat
`ME` no-op, likes (nibble + bait credit), small / medium / large
gifts, share and follow free catches, another seat, more likes,
medium and small gifts, a plain comment and a final small gift. The
test-shortened round timer expires inside the harness window, so the
screenshot shows the round-end ceremony with the top 3 and the
biggest fish.

## Judgment calls

- **Join keywords / gift mapping** are not stated on the source
  page; `ME`/`FISH` and the catch table above are the suggested
  defaults, all editable settings.
- **Test scale**: the round is 11s (real stream: 10 minutes) and
  the reel-in 1.4s (real: 2.5s, inside the suggested 2–4s) so the
  harness genuinely reaches the ceremony; real values are in the
  settings comments.
- **Whale shark** is a 12% roll on large catches landing at
  85–100 kg, so it stays rare and always tops the species list.
- **Seats persist** across rounds (kilos reset, people keep their
  rod); the waiting list promotes only into seats that free up.
- **Music**: no audio files ship (offline rule); the engine synth
  plays cast/reel pops, catch chimes and a fanfare for large and
  whale-shark catches.

## Deviation from the prompt

The prompt suggests a canvas/2D pond; this build is a **2D canvas
scene**: village houses/trees/fence behind a layered pond (ripples,
sparkles, underwater and jumping fish, lily pads, reeds, dragonflies),
a plank dock with detailed seated anglers (faces, hats, outfits,
rods, lines and bobbers), nibble/catch reactions with drawn fish per
species, and a ceremony with medals, trophy and the biggest fish —
original art only, no external assets, fully offline.
