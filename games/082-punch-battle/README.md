# Punch Battle — TikTok LIVE Game

An arcade fighting game: two cartoon fighters (🔴 RUBY vs 🔵 AZURE)
face off in a ring, viewers type **1** or **2** to pick a side,
every chat message from a sided viewer is a punch, likes build hype
into combo flurries, gifts hit harder, and a K.O. wins the round.
First to 2 round wins (best-of-3) takes the match.

## How to play (viewers)

- **💬 Comment `1`** — fight for 🔴 RUBY. **Comment `2`** — fight for
  🔵 AZURE. (Exact keywords from the source page.) Picking a side
  mid-fight also throws your first punch.
- **💬 Any comment** (once sided) — your fighter punches for 1 damage
  (rate-limited per viewer). Unsided comments are ignored with an
  on-screen "type 1 or 2" reminder.
- **❤️ Likes** — hype for the liker's side (unsided likes back the
  trailing side); every 50 hype triggers a 5-punch combo flurry.
- **🎁 Small gift** — heavy punch, 5 damage.
- **🎁 Medium gift** — special combo, 15 damage plus knockback.
- **🎁 Large gift** — SUPER attack, 30 damage with screen shake.
  Supers queue so two landing together play sequentially.
- **🔁 Share** — a jab (2 damage) for the sharer's side.
- **➕ Follow** — a heavy punch (5) lands for the side the follower
  picks with their next 1/2 message (immediately if already sided
  mid-fight).
- **Join** — prompt to type 1 or 2.
- **Side switching** — allowed only between rounds, never mid-round
  (`sideSwitchMidRound: true` relaxes this); a blocked switch still
  punches for your current side.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment `1` / `2` | Pick side (+ punch mid-fight) | Switch blocked mid-round |
| Comment (sided) | 👊 Punch, 1 dmg | Per-viewer rate limit |
| Comment (unsided) | Ignored + reminder | — |
| Like (per 50 hype) | 🔥 Combo flurry, 5×1 dmg | Hype is per side |
| Gift small (1–99) | Heavy punch, 5 dmg | — |
| Gift medium (100–499) | Special combo, 15 dmg | Knockback + shake-lite |
| Gift large (500+) | 🌟 SUPER, 30 dmg | Screen shake; queued FIFO |
| Share | Jab, 2 dmg | 10s per-viewer cooldown |
| Follow | Heavy punch, 5 dmg | On next 1/2 pick if unsided |
| Join (room entry) | — | "TYPE 1 OR 2" prompt |

Damage magnitudes are suggested defaults (not stated on the source
page) and editable in `SETTINGS` at the top of `game.js`.

## The round loop

Intro (pick your fighter) → "FIGHT!" → chat punches land in real
time, health bars drain, damage numbers pop → K.O. or timer expiry
(more health wins) → slow-mo K.O. celebration with the top punchers
→ next round intro, sides switchable again. First to 2 round wins
takes the match; then a fresh match starts. Match score, round and
side assignments persist across disconnects.

HUD: two health bars with names, HP and supporter counts, hype
meters, round timer, round number, match score, side counts,
last-hit banner with the puncher's photo, top-punchers leaderboard
and the fight feed.

## Edge cases

- **Spam** — per-viewer punch rate limit, likes batched into
  flurries, supers queued one at a time.
- **Empty room** — shadow-chat bots (🤖) pick both sides and trickle
  punches so the bars move; they stop the moment a human picks a
  side. Fighters idle-bob and taunt via the banner.
- **One-sided room** — if one side has zero human supporters for the
  callout window, a "RUBY/AZURE needs you — type 1/2" callout shows.
- **Tie** — both health bars empty in the same tick is a double
  K.O.: no score, the round replays. A dead-even timer decision also
  replays the round.
- **Gift from an unsided viewer** — they auto-back the trailing side
  so a paid gift always lands (`giftAutoSide: false` to require a
  pick first). Gifts between rounds rain on the corner.
- **Disconnect** — round timers freeze; match score, round and sides
  persist and restore.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: fighter names/colours,
health, intro/round/K.O. lengths, rounds to win, damage per
punch/gift tier/share/follow, like-to-flurry threshold and flurry
size, side-switch rule, gift auto-side, shadow-chat bots, one-sided
callout window.

## How to test

```bash
bash tests/run-all.sh 082-punch-battle
```

Or open `http://127.0.0.1:8901/games/082-punch-battle/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/082-punch-battle.json`)

Join prompt, side picks by both keywords (`1` and `2`), an unsided
comment reminder, the intro timer starting the fight, comment
punches from both sides, a blocked mid-round side-switch (still
punches), 50 likes triggering the combo flurry, small-gift heavy
punch, medium-gift special combo, large-gift SUPER, share jab,
follow heavy punch cashed in on the follower's `1` pick for the
K.O., a between-rounds side switch, and round-2 comments — so the
sequence drives a K.O., the celebration, and a round change.

## Judgment calls

- **Structure** (health bars, timer decision, best-of-3) is the
  prompt's suggested structure, implemented as settings.
- **Follow heavy punch**: if the follower is already sided mid-fight
  it lands immediately instead of waiting for a re-pick that the
  side-switch rule would block.
- **Unsided likes** hype the trailing side and **unsided gifts**
  auto-back it, so paid/earned actions are never silently dropped;
  both are documented and the gift behaviour has a setting.
- **Double K.O.** replays the round with no score (per prompt).
- **Test scale**: health 55 (real: 100), intro 2.8s (real: 10s),
  round timer 9s (real: 60s), K.O. break 3.5s (real: 10s), punch
  cooldown 700ms (real: 1s), one-sided callout 6s (real: 20s) so the
  harness genuinely reaches a K.O. and round 2; real values are in
  the settings comments. Damage values are the prompt's suggested
  1 / 5 / 15 / 30 at both scales.
- **Music**: no audio files ship (offline rule); the engine synth
  plays punch pops with rising combo pitch, K.O. thuds and fanfares.

## Deviation from the prompt

The prompt suggests a 2D/3D arcade stage (Unity/Godot, zoom-ins,
slow-motion replay camera). This build is a **CSS/SVG stand-in** in
the same spirit: chunky SVG fighters with exaggerated gloves in a
roped ring, bobbing idle, punch/hurt/K.O. poses, damage numbers,
screen shake on supers, K.O. celebration with top-puncher standings
— no external assets, fully offline. The "slow-motion replay" is a
held K.O. celebration frame rather than a true replay.
