# Stadium Chant — TikTok LIVE Game

A night-stadium chant duel: viewers fill two stands (RED vs BLUE),
and likes make their side's chant louder. The side with the higher
chant-energy meter when the round timer ends wins the round; first
to 2 round wins takes the match.

## How to play (viewers)

- **Comment RED or BLUE** — picks your stand (one switch per round,
  then locked). Viewers who never type a word are auto-balanced to
  the smaller side on their first like, comment or join.
- **❤️ Likes** — +1 chant energy to your side, batched every 0.5 s,
  capped at 20 energy/second per side so one tapper can't solo it.
- **🎁 Gift** — small = +5 energy + flag wave in your block;
  medium = +15 energy + flare; large = +30 energy + the giant tifo
  banner unfurls with your name on it.
- **🔁 Share** — +3 energy, once per viewer per round.
- **➕ Follow** — +5 energy + camera flash.
- **Join** — seated silently, no energy.
- **Other comments** — chant phrases ("ole", "lets go", "goal" …)
  show as chant bubbles; anything else is just chat.

## The loop

Lobby (stands fill) → round auto-starts once both sides have fans →
90-second duel (test default 20 s) → result celebration → 15-second
intermission → next round. Match ends at 2 round wins, then a new
match starts automatically.

## Ties, mercy and overtime

- **Mercy rule**: a side at 100 while the other is below 25 wins the
  round immediately.
- **Draw**: meters within 2 points at the whistle → 30-second
  overtime (test default 10 s) where every like counts double.
- **Still tied after overtime**: the side with more unique likers
  wins; if that is level too, the round is replayed.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: team names,
codes and colours, round/overtime/intermission lengths, match
length (first to N), energy values per like/gift tier, like-gain
cap per second, auto-start fan threshold, tifo display time, max
visible fans per stand, chant-phrase list.

## How to test

```bash
bash tests/run-all.sh 031-stadium-chant
```

Or open `http://127.0.0.1:8901/games/031-stadium-chant/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/031-stadium-chant.json`)

Covers: join, "RED!" / "BLUE" team picks, a wordless comment
(auto-balance to the smaller side), likes to both sides, small /
medium / large gifts (flag wave, flare, tifo), share, follow, a
team switch (allowed once per round) and a second switch attempt
(locked). The sequence runs past the short 20 s test round so the
harness also sees a real round end.

## Judgment calls (decided for this build)

- **Round length is 20 seconds** (`SETTINGS.roundLengthMs: 20000`)
  — deliberately short so the test harness can trigger a round end.
  For a real live stream, set it to `90 * 1000` (90 seconds, the
  prompt's suggested default). Overtime is 10 s in test, 30 s real.
- **Auto-start threshold is 1 fan per side** (real stream: 5) so
  the harness round starts as soon as both stands have a fan.
- **Loudest-fans strip** shows the top 3 contributors per side by
  total energy given (likes + gifts + shares + follows).
- **Team switch** is one per round, tracked per round number; a
  second switch attempt in the same round is refused with a feed
  note.

## Deviation from the prompt

The prompt calls for a 3D/low-poly stadium (Unity/Godot). This
build is a **2D canvas night stadium**: starry sky, moon and city
silhouette, roof truss, floodlight towers with light cones, a
scrolling LED ribbon, two tiered stands with a mexican-wave crowd,
detailed chanting fan characters (faces, hair/caps, team jerseys,
scarves, pumping arms, name pills), big team banners, waving flags,
capo mascots with megaphones on a striped pitch, chant sound-waves
and music notes from the leading stand, flare smoke, flag waves,
celebration confetti and a DOM tifo banner — all canvas-drawn,
original art, no external assets, fully offline.
