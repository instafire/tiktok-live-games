# 119 Mya's Ice Cream Cart

Original interactive-tycoon LIVE game in the format studied from a
Brazilian cartoon-cart live (mechanics only — all names, art and lines
are original). Mya the cat and her talking ice-cream cart sell scoops
in a plaza. Free actions are the currency: the loop never stalls
waiting for payers, and the rose is the upsell, not the gate.

Header: **HELP MYA GROW! LEVEL n: <stage>** with a progress bar to the
next stage — Cart Corner (250 scoops) → Plaza Stall (1,000) → Ice
Cream Shop (3,000) → Ice Cream Empire (10,000). Goals are cumulative
scoops sold. Level-up fires a celebration banner, changes the stage
name, backdrop, Mya's outfit (apron → stall vest → shop uniform + bow
→ empire crown + cape) and the cart (bigger awning → neon OPEN sign →
gold trim + crown).

## How viewers play
- **Share = 1 scoop sold.** Red alert pill with your name + a random
  flavour, counter +1, speech bubble, announcement naming you, then
  the catchphrase: *"Shares cost nothing. The cart confirmed it."*
- **🚂 Share Train:** shares within 10 s of each other chain a combo
  (x2, x3, …) with a draining combo meter and rising arpeggio.
  x5 = +5 bonus scoops, x10 = +15, credited to the share that hits
  the mark, with train banner + confetti. Letting the meter drain
  breaks the train visibly ("Train stopped at xN").
- **✨ Golden Scoop:** every 100 scoops arms a Golden Scoop (gold
  banner). The next share or flavour comment wins it: +10 bonus
  scoops, crown, name on the golden banner, prominent queue spot.
- **⭐ Flavour of the Day:** one featured flavour (chip under the HUD,
  star on its cart tub) pays **2 scoops** on share/comment sales.
  Rotates hourly and on every level-up.
- **Follow** = welcome announcement into the Scoop Family + queue
  spot + heart burst. Follow-goal bar advances in steps of 50;
  reaching it fires a followers party.
- **Likes/taps** refill the freeze meter (melts 1/s, cosmetic
  pressure); like-goal ladder parties at 1k / 5k / 10k / 25k / 50k /
  100k likes, with a like-goal bar under the HUD.
- **Comment a flavour** (strawberry, mango, chocolate, vanilla, mint,
  pistachio, blueberry, lemon, coconut, caramel) = that flavour sold,
  1.5 s per-viewer cooldown. Featured flavour pays double.
- **Comment commands:** `!menu` (flavour list overlay, featured
  starred), `!top` (leaderboard flash + top-3 overlay), `!goal`
  (stage progress callout). 10 s per-viewer + 3 s global cooldown per
  command, so spam can't flood the screen.
- **Rose (small gift)** = your avatar appears in the live, prominent
  at the front of the queue for 60 s, +1 scoop, rose-petal burst.
  Rose senders are never bumped out of the queue.
- **Medium gift = 10 scoops** + balloon drop. **Large gift = 50
  scoops** + Scoop Storm party, fireworks, confetti, Mya hearts-eyes
  + outfit sparkle. **Super gift (≥5,000 coins) = 100 scoops** +
  Mega Scoop Storm with bigger fireworks.
- **Milestones:** every 100 scoops a mini-celebration (confetti +
  bubble), every 500 a big party banner + fireworks.
- **Leaderboard race:** TOP 3 shows ▲ rank-change arrows + flash when
  someone overtakes, and a "close race / tied at the top" callout
  when #2 is within 5 scoops of #1.
- Permanent banner: "Send a Rose to appear in the live with Mya!"
  with a rotating free-action line (share / tap / follow / flavour /
  !commands).

## Unattended-live features
- **Idle attract mode:** after 60 s with no events, big rotating
  call-to-action prompts animate over the scene and Mya waves at the
  camera (sleepy Zzz between waves). Any event exits attract mode.
- **Sound:** WebAudio synth jingles per event (sale ding, combo
  arpeggio, gift fanfare, level-up) via the engine audio bus, no
  audio files. **🔊 Sound** button mutes/unmutes (persisted).
- **🗣 Voice** button (off by default) enables speechSynthesis TTS
  announcements. It only starts from the button click, so browser
  autoplay rules are respected.
- **Session stats strip** (streamer-facing): session time,
  scoops/min, top sharer, biggest gift, best Share Train. Hide with
  its ✕ button, or load with **`?clean=1`** to hide the session strip
  and all streamer buttons for a clean OBS capture.
- Testing/OBS overrides: `?sim=1` simulator panel (as every game),
  `?attract=<ms>` shortens the idle threshold, `?weather=rain|petals|bubbles`
  forces an ambient weather event.

## Graphics
Canvas-drawn everything, no external art. Three parallax layers (far
hills/rooftops, houses, foreground bunting + flower corners), day
cycle per stage (morning → midday → sunset at the Shop → starry dusk
with string-light glow at Empire, sun drifting over the session),
occasional ambient weather (petal drift, bubbles, light rain with
umbrellas over customers), detailed Mya + talking cart + distinct
customers (species, outfits, hats/glasses/bows, walk-in animation,
happy-hop + heart emote on buying), and a particle system (confetti,
petals, hearts, balloons, fireworks, sparkle trails, scoop splash).

## Persistence
Scoops, stage, likes, leaderboard, rose list, featured flavour,
Golden Scoop progress/winner, best train, milestones and goal
progress persist in localStorage (`tiklive:119-myas-ice-cream-cart`)
with no expiry, so progress survives reloads and across sessions.
Reset with the **↺ Reset progress** button on the page (or the
simulator's Reset), which clears the saved state back to Level 1,
0 scoops.

## Judgment calls / defaults
- Stage goals are cumulative totals (250 / 1,000 / 3,000 / 10,000),
  so each stage's bar fills over that stage's span only.
- Featured-flavour doubling applies to share/comment sales, not gift
  bundles (gifts already have fixed bundle sizes).
- Combo/golden bonus scoops credit the triggering viewer and count
  toward stage/milestone/golden progress like normal sales.
- The engine has no super tier, so ≥5,000 coins is handled game-side
  as the mega storm (large ×2 scoops).
- Freeze meter is cosmetic — melting never punishes or resets
  progress; it exists to give taps a visible job.
- Party/celebration overlay 4.5 s (test-shortened; real 8 s in
  SETTINGS comment). All economy numbers are editable in SETTINGS.

## Deviation
Canvas-drawn cat + cart + plaza (no external art), engine synth
audio + optional browser TTS, fully offline. Real TikTok events plug
in via `docs/CONNECTOR.md` — the game only talks to the engine event
bus.

## Test
`bash tests/run-all.sh 119-myas-ice-cream-cart` — 30-event sequence
exercises join, a 5-share Share Train (x5 bonus), follow, `!menu` /
`!top` / `!goal` commands, flavour comment, 1,000-like party, rose
(petals), medium gift (balloons), large gifts crossing the 100-scoop
milestone and arming the Golden Scoop, a share winning the Golden
Scoop, super gifts (5,000 coins, mega storm), crossing the real
250-scoop goal into Level 2, the 5,000-like ladder party, the
500-scoop milestone banner, and a closing share train. Verified end
state: 554 scoops, Level 2, combo best x11 (x10 bonus fired),
5 Golden Scoop wins, milestones 5×100 + 1×500. Attract mode,
weather override and `?clean=1` verified separately via
`?attract=2500&weather=petals` (idle screenshot) and a clean-mode
probe. No test-shortened goals needed.
