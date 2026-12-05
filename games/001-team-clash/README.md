# Team Clash

Two viewer teams (A vs B) fight a continuous battle on a side-on arena.
Gifts fire special attacks for the sender's side.

## Controls (chat)

| Input | Effect |
|---|---|
| Comment `A` / `B` | Join that side (1 fighter per viewer). Commenting the other letter switches sides — once per round, 10s cooldown. |
| Like | Damage to the enemy team: each like = 1 damage point, applied in 1-second buckets. Likes from a team member hit the opposing team; likes from spectators hit the team currently ahead. |
| Gift small (1–99 coins) | Strike — 25 damage for the sender's team. |
| Gift medium (100–499 coins) | Area Blast — 80 damage + screen shake. |
| Gift large (500+ coins) | Heavy Strike — 200 damage + team-wide 1.5x damage buff for 10s + big shake. |
| Follow | +5 morale for the follower's team (temporary damage boost, 15s). |
| Share | Confetti + fighter cheer. |
| Join | Welcome banner only. |

## Loop

- 3-minute rounds (default `SETTINGS.roundLengthMs`). Fighters clash automatically; each fighter deals damage every 500ms.
- Win metric (default `SETTINGS.winMetric = 'damage'`): the team that dealt the most damage when the timer ends wins. If a team's HP hits 0 first, that round ends immediately.
- Tie at timer end → overtime sudden-death: next damage wins.
- 10-second victory screen names the winning side and the top 3 damage dealers, then the next round auto-starts with teams kept.
- Empty room / one-sided room: AI fighters ("AI Bolt", etc.) fill each side up to 3 fighters, so the screen never stalls. When real viewers fill a side, surplus AI retire.

## Streamer controls

On-screen buttons: Start, Pause, Reset round, Mute. All tunables live in the
`SETTINGS` object at the top of `game.js`: round length, victory length, win
metric, team HP, damage per like, fighter DPS, switch cooldown / max switches,
follow morale, gift-tier → attack mapping (damage + cooldown + buff), auto-balance,
AI minimum, team colours/names, join text, roster keep time (60s across disconnect).

## How to test

```bash
bash tests/run-all.sh 001-team-clash
```

The scripted sequence (`tests/sequences/001-team-clash.json`) covers: Ava joins A,
Liam joins B, Maya joins A, a 50-like bucket, a gift of each tier (Noah small,
Zoe medium, Ethan large), a share, a follow, a plain comment, then Ava switches
A → B after the 10s cooldown. The harness asserts game state changed and saves
a screenshot to `tests/screenshots/001-team-clash.png`.

Manual checks (open with `?sim=1` for the simulator panel):

- (a) Comment `A` then `B` with the same name — the fighter switches sides.
- (b) Send a gift — an attack with the sender's name appears in the feed within 1s.
- (c) A full round ends, declares a winner, and restarts. For a quick check, set
  `SETTINGS.roundLengthMs = 20000` in `game.js` and reload.
- (d) Load the page with no events — AI fighters battle on both sides.
- Disconnect/reconnect: the sim panel's Disconnect freezes events; rosters are
  saved every 15s and restored for 60s after a reload.
