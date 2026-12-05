# Car Wash — TikTok LIVE Game

A realistic first-person car wash: the streamer pressure-washes a car
clean while every comment throws a mud ball at it. Get the car to 100%
clean before the round timer ends.

## How to play (viewers)

- **Comment (any text)** — throws a mud ball at the car with your name
  and photo; the splat lands where it lands and your name shows briefly
  on the car. Commenting is joining; no keyword. First comment marks
  you as a participant. Per-user cooldown (~5s) so one person can't bury
  the car alone.
- **🎁 Gift, small tier** — **foam cannon burst** (help): blasts foam
  over the car and cleans some dirt off.
- **🎁 Gift, medium tier** — **mud bucket** (hazard): a big golden-ish
  splat dumps a large amount of dirt on the car.
- **🎁 Gift, large tier** — **second washer** (help): a second nozzle
  auto-cleans the dirtiest panels for 25 seconds.
- **❤️ Likes** — add washer pressure (faster cleaning while the like
  rate is high), batched.
- **Follow** — a single **golden mud ball** (bigger splat than a
  comment).
- **Share** — foam burst.
- **Join** — welcome only.

## The loop

Dirty car arrives → streamer pressure-washes panels clean → each
comment splats fresh mud → clean % rises and falls → hit 100% (fanfare,
next car arrives dirtier) or the timer ends (round score = best clean
%, next round starts dirtier). Score is best clean percentage +
cars washed tonight.

## Streamer controls

Hold click on the car (or hold the **HOLD TO WASH** button, or hold
SPACE) to spray; move the mouse (or arrow keys / WASD) to aim the
nozzle. **RESET CAR** re-dirties the current car without ending the
round.

Edit the `SETTINGS` object at the top of `game.js`: round timer length
or endless mode, mud per comment + per-user comment cooldown, like →
pressure strength, gift mappings + tier thresholds, car models/colours
rotation, starting dirt per round, washer power, reset behaviour.

## How to test

```bash
bash tests/run-all.sh 028-car-wash
```

Or open `http://127.0.0.1:8901/games/028-car-wash/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/028-car-wash.json`)

Covers: join, two comments (two mud balls with name/photo), a repeat
comment from the same viewer inside the cooldown (blocked — no second
splat), likes (pressure boost), a small / medium / large gift (foam
burst, mud bucket, second washer), share (foam burst), follow (golden
mud ball), and a final comment. The harness asserts game state changes
after the sequence (dirt, clean %, totals, pressure).

## Judgment calls (decided for this build)

- **Timed rounds of 3 minutes by default** (score = best clean % +
  cars washed); `SETTINGS.endlessMode` switches to endless (car done
  at 100%, new dirty car arrives). Difficulty rises: more starting
  dirt each round.
- **Gift tiers split help/hazard**: small = foam cannon (help),
  medium = mud bucket (hazard), large = second washer (help). This is
  the prompt's suggested default. `SETTINGS.giftSmall` /
  `giftMedium` / `giftLarge` are editable (`'foam'`, `'mud'`,
  `'washer'`), and `SETTINGS.flipGiftRoles = true` swaps the small
  and medium roles if the streamer wants small = mud and medium =
  foam instead.
- **No lose state beyond the buzzer**: there is no "car ruined"
  ending; the round simply ends at the timer and the score is the
  best clean %.
- **Dirt is capped**: per-user comment cooldown (5s) plus a cap on
  dirt added per second (12 units), so a raid can't instantly max
  dirt.
- **Empty room**: a slow auto-mud drip (one small splat every 9s)
  keeps the game from being trivial under streamer-only washing.
- **Disconnect**: the engine freezes events and the tick loop skips
  timer/dirt updates while disconnected, so the round resumes with
  the same clean % on reconnect.

## Deviation from the prompt

The prompt asks for a realistic 3D car wash bay. Offline, with no
photo-real 3D model available, the car is a detailed canvas-drawn
side view (body, windows, wheels, headlight, wash-bay walls, ceiling
lights, floor) with a dirt layer that the washer erases. The dirt
mask is clipped to the car-body path, so mud never renders outside
the car. The nozzle is visible at the bottom centre and aims from
there, as specified.
