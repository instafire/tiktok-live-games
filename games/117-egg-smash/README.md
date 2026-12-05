# 117 Egg Smash

A giant egg hangs over a steel tray and viewers hit it by name — spike
strikes and steel balls spread the cracks, yolk leaks, and whoever
lands the breaking hit gets a golden crown on screen. Crown ceremony,
then a new egg drops and the loop restarts. Eggs broken, crown holders
(hall of fame) and session damage persist across reloads.

## How viewers play
- **Comment `hit` or `smash`** = spike strike, 1 damage, your name on
  the impact (per-viewer cooldown 3 s; a blocked hit is called out in
  the feed, not silently dropped). Other comments show in chat only.
  First action per viewer puts their name + avatar on the hitters strip.
- **Gifts drop the steel ball:** small 5 damage, medium 7, large 10
  with a visible BIG ball. Unjoined gifters register on the strip.
- **Likes:** every 50 likes = one tap (1 damage) credited to the top
  liker of that window. **Follow** = welcome tap (1) with your name.
  **Share** = steel-ball hit (5) for the sharer. **Join** = welcome.
- Hits queue FIFO behind a global rate cap (one lands per 200 ms) so a
  burst can't insta-break the egg; the first processed final hit
  breaks it and every queued overflow hit carries onto the next egg —
  paid gifts never drop.
- **Streamer:** Space / button = streamer spike, `N` / button = drop a
  new egg (skips the ceremony or swaps the egg), idle-tap toggle.
  Unattended fallback: after 25 s with no hits the studio spike taps
  once so an OBS source never stalls; streamer input pre-empts it and
  gifts never trigger it.

## Judgment calls / defaults
- No join keyword is stated, so participation is by hitting: any
  comment, like burst, gift, follow or share registers the viewer;
  `hit`/`smash` is the explicit strike keyword.
- Damage values follow the prompt's suggested defaults (hit 1, gift
  ball 5, large 10); medium interpolated at 7. All in `SETTINGS`
  (`giftDamage`), along with crack-stage thresholds (hairline 1%,
  spiderweb 34%, yolk leaking 67%, critical 90%), ceremony length,
  hall-of-fame size and the optional per-egg timer (default off).
- Test-shortened scales (real values in SETTINGS comments): egg HP 32
  (real 100 — raise `eggHp`, not the damage), ceremony 4.5 s (real
  10 s), idle tap 25 s (real suggestion 45 s).
- Like taps credit the window's top liker rather than landing nameless,
  so every point of damage has a name on it, per the concept.

## Deviation
Prompt recommends Unity/Godot 3D with a crack shader. This is a canvas
stand-in: a character egg (face that panics through the crack stages,
boxing gloves, bowtie, dangling feet) hanging from a crane chain on a
TV-studio stage — curtains, marquee bulbs, spotlights, steel-ball pile,
crown pedestal, bolted steel tray — with seeded staged crack polylines
(stable per egg), yolk leak/drips, drawn spike lance / riveted steel
ball / welcome glove impacts with shell-chip particles, broken-shell
+ dizzy yolk-pool ceremony, engine synth audio only (spike thock, ball
thud, crack creak, fanfare), fully offline.

## Test
`bash tests/run-all.sh 117-egg-smash` — sequence joins, spike-hits,
like-taps, follow-taps, share-balls and fires small/medium/large steel
balls until Noah's large ball breaks the egg and he is crowned; a
queued hit during the ceremony carries onto the next egg.
