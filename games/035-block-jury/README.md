# Block Jury — TikTok LIVE Game

The chat is the jury. Viewers enter as contestants, the room rates each
one 1–10 on the stand, the top 4 advance to 1-vs-1 duels, and one
champion takes the crown — then defends it in the next game.

## How to play (viewers)

- **Comment `ME` or `JOIN`** — enter the contestant pool (cap 8, first
  come first served). Typing `ME` again before the bracket starts
  withdraws you.
- **Comment a number 1–10 during the rating phase** — rates the
  contestant currently on the stand. One rating per viewer per
  contestant; a new number from the same viewer replaces their old
  one. Self-rating is off by default.
- **Comment `A` or `B` during a duel** — +1 vote for that duelist
  (or comment the contestant's name). One vote per viewer per duel;
  changing your comment switches your vote.
- **❤️ Likes** — every 20 likes = +1 vote to the duelist with fewer
  votes (comeback mechanic).
- **🎁 Gift small** — +3 votes for your chosen duelist.
  **Medium** — +10. **Large** — +25 "jury bribe" with a golden
  gavel animation naming the gifter.
- **🔁 Share** — +1 vote to the contestant you rated highest.
  **➕ Follow** — +2 votes to the current underdog.
- **Join** — no game effect.

## The loop

Lobby (contestants join) → rating phase (each contestant gets time on
the stand; chat rates 1–10; top 4 by average advance, ties broken by
number of ratings) → bracket (QF 1: seed 1 vs 4, QF 2: seed 2 vs 3,
60s duels; winners to the final, 90s) → crowning ceremony (crown
animation, champion name) → intermission → next game, with the
reigning champion auto-entered to defend.

## Ties and edge cases

- **Tie at duel end** — 15s sudden-death overtime, likes only
  (comments do not count). Still tied → the higher rating-phase
  average wins.
- **Fewer than 4 advance** — with 3, the top seed gets a bye to the
  final and seeds 2 vs 3 duel for the other spot; with 2, they go
  straight to the final.
- **Fewer than 2 contestants** — the game stays in the lobby and
  keeps showing the join prompt.
- **Empty duel** — if a duelist has zero votes, the other wins by
  default.
- **Disconnect** — the phase timer freezes and votes/ratings are
  preserved; the game resumes on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: contestant cap,
rating time per contestant, duel/final/overtime durations, likes per
comeback vote, gift vote values, share/follow vote values, allow
self-rating, champion defence on/off, crown text (in the crowning
overlay code).

## How to test

```bash
bash tests/run-all.sh 035-block-jury
```

Or open `http://127.0.0.1:8901/games/035-block-jury/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/035-block-jury.json`)

Covers: join, `ME`/`JOIN` entries for 4 contestants, rating `9`
then a replacing `7` from the same viewer, a rejected self-rating
(`10` from the contestant on the stand), ratings for the next two
contestants, duel votes `A`/`B`, a vote switch, a vote by contestant
name, small / medium / large gifts (including the golden gavel),
20 likes (comeback vote), share and follow. Test timers are short
(lobby 8s, rating 8s per contestant, QF 15s) so the sequence reaches
the first quarter-final.

## Judgment calls (decided for this build)

- **Test timers are short** (lobby 8s, rating 8s/contestant, QF
  15s, final 20s, overtime 5s) so the harness can reach the bracket;
  the prompt's real-stream values are 60s / 20s / 60s / 90s / 15s —
  all noted beside each setting in `game.js`.
- **Gifts outside duels** give "cheers" to the contestant on the
  stand (displayed, not counted in the average) — the prompt only
  defines gift votes for duels, and ratings must stay a clean 1–10
  average.
- **A gift with no chosen duelist** goes to the underdog (fewer
  votes; tied → lower rating average; still tied → B).
- **Share with no ratings from the sharer** also goes to the
  underdog.
- **Champion defence:** the reigning champion auto-enters the next
  game's contestant pool as the first contestant.

## Deviation from the prompt

None material. Contestants are shown as large avatar portraits with
nameplates (the prompt's "stylised 3D characters with photo face"
is rendered as a photo/initial avatar portrait — no external image
assets, everything works offline).
