# Border Control — TikTok LIVE Game

A passport booth where viewers line up with their photo and country,
and the streamer inspects each traveller and stamps **APPROVE** or
**DENY**. Legit travellers should be waved through; wanted, expired
or mismatched ones must be denied — letting a wanted person through
sets off the alarm. Score game: each shift ends on its timer (or
after 20 travellers) with a rank from Rookie to Chief Inspector.

## How to play

- **💬 Comment `ME`** (suggested default — the source page states no
  exact keyword) **or your country name** (e.g. `Canada`, `Japan`) —
  join the queue with your photo and country flag. One place in
  line; repeat comments do nothing while queued. The queue strip
  shows the next 5 travellers.
- **Streamer stamps** — `A` key / ✅ APPROVE button, `D` key /
  ⛔ DENY button. Inspect first: passport photo vs face, passport
  country vs the traveller's flag, expiry year, and the wanted
  board (real wanted names hide among decoys).
- **💬 Shout `APPROVE` / `DENY`** — crowd advice; if the majority
  call matches the correct verdict, a hype tick is scored.
- **❤️ Likes** — overtime: each batch adds seconds to the shift
  timer, capped per shift.
- **🔁 Share** — join the queue and move one place up.
  **➕ Follow** — join the queue. **Join** — welcome flash only.

## Input → action table

The gift mapping is not stated on the source page; the table below
is the suggested default, editable in `SETTINGS`. Gift effects
never auto-stamp — the streamer always makes the call.

| Input | Effect |
|---|---|
| Comment `ME` / country | Join the queue with photo + flag |
| Comment `APPROVE` / `DENY` | Crowd advice tally; majority-correct = hype tick |
| Gift small (1–99) | 🔎 Tip: the papers glow, revealing one hint (expiry / photo / country / wanted board) |
| Gift medium (100–499) | 🧳 Search: luggage search reveals whether the traveller is wanted |
| Gift large (500+) | 👑 VIP lane: the gifter jumps to the front of the queue (joining if needed) with a red-carpet moment |
| Like (per batch) | ⏱️ Overtime seconds on the shift clock, capped |
| Share | Join queue + move one place up (10s cooldown) |
| Follow | Join the queue |
| Join | Welcome flash, no queue effect |

## Scoring and the shift loop

Booth setup → shift: travellers step up one at a time, the streamer
inspects and stamps, the result reveals immediately with a stamp
animation and point update. A wanted person appears roughly 1 in 4
travellers (setting), plus expired passports and photo/country
mismatches.

| Outcome | Points |
|---|---|
| Correct stamp | +1 |
| Deny a legitimate traveller | −1 |
| Approve expired / mismatched | −1 |
| Approve a wanted person | −2, alarm klaxon, −4s time penalty |

The shift ends on the timer (5 minutes on a real stream) or after
20 travellers. The results screen shows correct stamps, mistakes,
wanted caught/slipped, crowd hype and the rank
(Rookie → Officer → Inspector → Senior Inspector → Chief
Inspector), then the next shift opens — the queue carries over.
There is no hard fail: a bad shift just earns a low rank.

## Edge cases

- **Spam** — one queue place per viewer, repeat joins ignored,
  likes batched, advice cooled down per viewer, share cooldown,
  queue capped (VIP still gets in).
- **Empty room** — bot travellers (🤖) step up whenever the queue
  is empty so the streamer can always play; humans take the line
  as soon as they comment.
- **Tie** — none apply; results are counts.
- **Disconnect** — the shift timer freezes; shift count, best
  score and score are saved and restored.
- **Privacy** — only the viewer's public name/photo and stated
  country are shown; passport details are invented game data,
  never real document data.
- **Gift from an unqueued viewer** — hints/searches apply to the
  current traveller, and a large gift puts the gifter in the VIP
  lane, so a paid gift always does something.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keywords, queue cap,
shift length / traveller count, wanted/expired/mismatch frequency,
points per outcome, like-overtime value and cap, the gift→hint/
search/VIP mapping, stamp keys (A/D) and buttons, bot travellers,
and the auto-officer fallback (below).

## How to test

```bash
bash tests/run-all.sh 072-border-control
```

Or open `http://127.0.0.1:8901/games/072-border-control/?sim=1`,
comment `me` from the panel, then stamp with the A/D keys or the
on-screen buttons.

## Test sequence (`tests/sequences/072-border-control.json`)

Join flash, queue joins by `ME` and by country (`Canada`, `Japan`),
a repeat `ME` no-op, likes for overtime, a small-gift hint, crowd
`APPROVE` advice, a medium-gift luggage search, a large-gift VIP
lane jump, share (join + move up), follow join, crowd `DENY`
advice, another hint and a plain comment. The test-shortened shift
timer expires inside the harness window, so the screenshot shows
the results screen with the rank.

## Judgment calls

- **Join keyword `ME` / country name** and the gift table are the
  suggested defaults, shown on screen and editable.
- **Auto-officer fallback**: this is a streamer-stamped game, but an
  unattended OBS source (and the test harness, which cannot press
  keys) would stall forever on the first traveller. If the streamer
  hasn't stamped within `autoOfficerMs` (3.8s), the booth officer
  stamps at 82% accuracy so the queue keeps moving and mistakes —
  including wanted slips and the alarm — can genuinely happen.
  Streamer stamps always pre-empt it, gifts never trigger it, and
  setting `autoOfficerMs: 0` makes stamps streamer-only.
- **Test scale**: setup 2.6s (real: 15s suggested), shift 7.5s
  (real: 5 minutes), overtime +1s per 20 likes capped +5s (real:
  +5s per 50, cap +60s) so the harness reaches the rank screen;
  real values are in the settings comments.
- **Wanted board** lists the wanted travellers currently in line
  mixed with decoy names — spotting the match is the inspection.
- The detail page could not be fetched (rate-limited), so the
  wanted/alarm design follows the catalogue description; confirm
  with the streamer before locking.

## Deviation from the prompt

The prompt describes a stylised **3D booth** (Unity/Godot); this
build is a **detailed 2D canvas checkpoint** (graphics redo):
layered hall with windows, bunting and a passing plane; a uniformed
officer (cap, badge, tie, stamp tool) in a glass booth; a detailed
traveller (deterministic skin/hair/outfit/glasses/beard, passport in
hand, suitcase, flag, nervous/happy/sad/sneaky/shock reactions,
robot travellers included) under a scanner arch; a passport panel
whose drawn portrait matches or mismatches the traveller; wanted
board, crowd-advice tally, rope queue of mini travellers, barrier
arm, VIP red carpet, stamp-slam and alarm beacons. HUD, APPROVE/DENY
buttons, leaderboard and feed stay DOM. No external assets, fully
offline. Stamp thud, scanner beep, success
chime and alarm come from the engine synth.
