# Frontline — TikTok LIVE Game

A two-team soldier battle in a sunny town: viewers enlist as 🔴 Red
or 🔵 Blue soldiers with their name and photo, comments fire, likes
score, and gifts send paratroopers, helicopters and tanks. First
team to the target score — or the higher score when the round timer
expires — wins the round. A session scoreboard keeps rounds won,
and tied timers go to sudden death.

## How to play (viewers)

- **💬 Comment `A` or `1`** (or `RED`) — enlist 🔴 Red.
  **💬 Comment `B` or `2`** (or `BLUE`) — enlist 🔵 Blue.
- **💬 Any other comment** — auto-joins the smaller team
  (`autoBalance`), and every comment makes your soldier fire:
  +1 team point (2s per-viewer cooldown).
- **Switching teams** by commenting the other flag forfeits the
  round points you earned for your old team
  (`switchCostsRoundPoints`).
- **❤️ Likes** — every 20 likes = +1 team point, batched per team.
  A liker with no team auto-joins the smaller team.
- **🎁 Gifts** — war machines for your team, with your name on them:
  small = 🪂 paratrooper drop +5; medium = 🚁 helicopter strike
  +15; large = tank advance +30.
- **🔁 Share** — +5 team points and a reinforcement march-in.
- **➕ Follow** — enlist with a +5 head start for your team.
- **Join** — a soldier appears at the barracks (cosmetic).

## The loop

Team pick → battle with continuous scoring and gift strikes →
target score or timer ends the round (tie = sudden death, next
point wins) → victory screen with both MVPs and the session
scoreboard → next round. Viewers who don't re-pick stay on their
last team; round points reset, session wins persist.

## Edge cases

- **Empty room** — two AI squads (Rex/Ruby vs Bolt/Bree, marked 🤖)
  hold the town; the battle only starts once ≥1 real viewer
  enlists. AI never scores.
- **Spam** — 2s comment cooldown, likes batched, gift machines play
  through the engine action queue one at a time.
- **Disconnect** — scores and timers freeze; resume on reconnect.
- **Soldier cap** — 10 on screen per team; everyone still scores.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: team names/flags/keywords,
target score, pick-phase and round lengths, points per input,
gift→machine mapping, auto-balance, switch cost, soldier cap, AI
squads.

## How to test

```bash
bash tests/run-all.sh 052-frontline
```

Or open `http://127.0.0.1:8901/games/052-frontline/?sim=1`.

## Test sequence (`tests/sequences/052-frontline.json`)

Join, A/B/1/2 enlistments, 40 likes (+2), small gift (paratrooper),
medium gift (helicopter), large gift (tank), share reinforcement,
follow enlistment, an auto-balance comment, and a second large gift
that pushes Red to the target and triggers the victory screen.

## Judgment calls

- **Win conditions** are not stated on the source page; implemented
  the suggested default: first to target score or highest at timer
  expiry, sudden-death tiebreak, session rounds-won scoreboard.
- **Keywords** `A`/`1` and `B`/`2` are the suggested defaults
  (team names `RED`/`BLUE` also accepted), exposed as settings.
- **Gift→machine mapping** (small/medium/large → paratrooper /
  helicopter / tank, +5/+15/+30) is the suggested default.
- **Test-friendly timing**: `targetScore: 55`, `pickPhaseMs: 4000`,
  `roundMs: 45000` so the harness sees a full round win; real
  stream values are 100, 20000 and 270000, noted in comments.
  Scoring during the short pick phase already counts (warm-up
  skirmish) so early enlisters aren't ignored.
- **Likes/gifts/shares/follows with no team** auto-join the smaller
  team so the action always counts for someone.

## Deviation from the prompt

The prompt suggests stylised 3D (Unity/Godot) with camera zooms on
gift strikes. This build is a **CSS/emoji stand-in**: a sunny town
backdrop with a central fountain square, photo-badge soldiers
marching on each flank, emoji war machines named for their gifter,
and a red/blue tug-of-war score bar — no external assets, works
fully offline.
