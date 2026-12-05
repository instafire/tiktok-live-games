# Live Concert — TikTok LIVE Game

A night concert where viewers join the crowd in front of the stage as
fans with their name and photo, jump on the beat, crowd surf, and light
up the show with gifts. A hype meter rises with chat activity; songs
play in sets of 3, the top contributor of each song is crowned fan of
the song, and if hype is high at the end of a set the band plays an
encore and the top contributor of the set is crowned fan of the set.
No lose condition — it is a party/ambience game.

## How to play (viewers)

- **Any comment** — joins the crowd as a fan (once per viewer) and
  earns +2 contribution points (5s per-viewer cooldown).
- **Comment `surf`** — requests a crowd surf. Requests queue up and
  play one at a time; one request per viewer per song. The surfer's
  name and photo cross the crowd big, over raised hands.
- **❤️ Likes** — every 25 likes = +1% hype (batched); likes also earn
  the liker +1 contribution point per 25.
- **🎁 Gifts** — show moments by tier, and 1 coin = 1 contribution
  point:
  - Small (1–99): the fan's phone light waves 📱✨, +2% hype.
  - Medium (100–499): spotlight on the gifter's fan + confetti, +5% hype.
  - Large (500–999): pyrotechnics + a crowd surf for the gifter, +10% hype.
  - Very large (1000+, `veryLargeCoins`): full stage light show,
    +25% hype, plus the crowd surf.
- **🔁 Share** — +5% hype, +10 contribution points.
- **➕ Follow** — joins (or moves to) the front row with a glowing
  wristband, +3% hype, +10 contribution points.
- **Join** — walks into the crowd at the back (cosmetic).

## The loop

Song plays (fans jump in sync, hype moves, crowd surfs fire from the
queue) → song ends → fan of the song crowned (banner + fanfare) →
next song → after 3 songs, the encore check: hype ≥ 60%
(`encoreThreshold`) triggers an encore song, then the fan of the set
is crowned and a fresh set begins. Below the threshold the set just
ends and the next set starts. Hype decays slowly toward a 20% floor,
so an empty room never flatlines. Hype milestones level the show up:
Warm-Up → Lights Up (40%) → Confetti Cannons (60%) → Pyrotechnics
(80%) → FULL SEND (95%).

On-screen fans are capped at 40 (`fanCap`, front-row first); everyone
else stays in the crowd list under the venue.

## Edge cases

- **Surf spam** — one surf request per viewer per song via comment;
  gift surfs bypass the limit (they paid for it) but still queue
  one-at-a-time and never duplicate a queued/surfing fan.
- **Comment join deduplicated** — one fan per viewer.
- **Empty room** — six AI house fans (Nova, Beat, Echo, Lyric, Tempo,
  Vinyl, marked 🤖) keep the crowd jumping; hype decays to the 20%
  floor. AI fans never earn points or take a crown.
- **Tie for fan of the song/set** — the earlier top contributor wins
  (tracked by first point-gain time).
- **Disconnect** — the song timer, hype decay and surf queue freeze;
  crowd, hype, set and crowns are saved every 30s (and on events) and
  restored on reconnect or restart.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: surf keyword,
fan cap, playlist, song length, songs per set, encore threshold,
hype start/floor/decay, likes-per-hype, share/follow hype, the full
gift→moment mapping (`giftHype`, `veryLargeCoins`), surf duration
and per-song limit, contribution points per input, show-level
milestones, AI fans. There is no built-in music track — play your own
tracks under the browser source (the prompt leaves music to the
streamer); the engine's synth covers pops, pyro thuds and fanfares.

## How to test

```bash
bash tests/run-all.sh 057-live-concert
```

Or open `http://127.0.0.1:8901/games/057-live-concert/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/057-live-concert.json`)

Covers: join, comments spawning fans, a `surf` request that plays from
the queue, likes raising hype, small gift (phone light), medium gift
(spotlight + confetti), large gift (pyro + queued crowd surf), share
(+5% hype), follow (front-row wristband), a second surf request, more
likes/comments/gift. The short test song length (4s × 3 songs) means
the set ends inside the harness window with hype above the encore
threshold, so the sequence also proves fan-of-the-song crowning and
the encore trigger.

## Judgment calls

- **Song length is 4s in the test default** (`songLengthMs: 4000`) so
  the harness sees songs end, a set finish and an encore; the real
  stream value is 150000 (2.5 min, prompt suggests 2–3 min).
- **Join keyword**: the prompt's suggested default — any comment joins
  the crowd; `surf` is the exact crowd-surf keyword (`surfWord`).
- **Gift mapping** follows the prompt's suggested defaults exactly,
  with "very large" defined as ≥1000 coins (`veryLargeCoins`) since
  the engine tiers stop at large (500+).
- **Contribution points** (not stated on the source page) decide fan
  of the song/set: comment +2, 25 likes +1, share/follow +10,
  gift 1 coin = 1 point. All editable settings.
- **Follow hype +3%** added on top of the prompt's front-row
  wristband so follows visibly move the meter.
- **Join event** adds the fan at the back of the crowd (the prompt's
  "walks into the crowd at the back, cosmetic only") rather than
  waiting for a first comment.

## Deviation from the prompt

The prompt recommends Unity/Godot for a 3D crowd with camera pans and
tracking shots. This build is a **detailed 2D canvas scene**: a night
festival stage with truss lights, sweeping beams, an LED screen with the
current song and equalizer, a four-piece band (guitarist, singer,
drummer, keyboardist) with faces, outfits and idle animation, speaker
stacks, a barrier and silhouette crowd, and every named fan drawn as a
jumping character with hair, outfit, lightstick/phone light, glowing
wristband and name pill — front row centred, spotlight cone on gift
spotlights, the crowd surfer carried across raised hands, confetti,
pyro fireworks and floating notes by hype level. No external assets,
works fully offline. The hype meter is a horizontal bar under the HUD
instead of the prompt's vertical side bar, to keep the crowd full-width.
