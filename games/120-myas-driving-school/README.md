# 120 · Mya's Driving School — Licence Review

Original comment-judging show in a studied TikTok LIVE format (mechanics only;
all characters, names, lines and art are original). Viewers comment a driving
confession, Mya the cat instructor reads it aloud, a personalised licence card
slides up, and a rubber stamp slams the verdict. The card is the screenshot
reward. 1080×1920, OBS/TikTok LIVE Studio browser source, simulated events by
default (`?sim=1` dev panel); real events plug in via `../../docs/CONNECTOR.md`.

## How to play

- **Comment** any driving confession → you join the queue (position toast;
  same user + same text deduped, queue capped at 30).
- Every ~12s (SETTINGS `verdictEveryMs`; a backlog speeds judging up toward a
  5.2s floor) Mya picks the front driver and reads the fixed script:
  *"[user] says: [comment]. [reaction]. [VERDICT]! [joke/advice]."*
  Speech bubble/subtitle always on screen; **🗣 Voice** toggle enables
  speechSynthesis TTS (off until clicked, browser autoplay rules).
- The cream **PAWSVILLE DRIVER LICENCE** card slides up: avatar, name,
  generated licence number, funny vehicle class (Class S Shopping Cart,
  Turbo Tricycle…), DOB/expiry, quoted confession, cursive signature — then
  the diagonal stamp slams with shake + thud.
- **Follow** = welcome + queue priority. **Share** = fast pass (jumps queue).
  **Likes** = confetti + honks every 1,000.
- **Gifts**: rose/small = priority next + petal burst; medium = golden licence
  card frame; large = instant next verdict + fireworks. Biggest total gifter
  fills the framed **TOP DONATOR / STUDENT OF THE MONTH** poster
  ("Your name here!" until then). Boosts bank if you gift/share before
  commenting.
- **Locations rotate** every 3 minutes or 6 verdicts: Pawsville Driving
  School → Ghostly Manor Garage → Sunken Reef Driving Range → Molten Volcano
  Test Track → Neon Tokyo Drift School → Snowy Mountain Pass Academy. Each
  re-skins backdrop, floor, palette, sign, nameplate and particles.
- Idle 45s → attract mode: rotating CTAs + ghost-typed example confessions.

## Verdict engine

Keyword scoring of the comment. Safe words (seatbelt, speed limit, mirrors,
signal, yield, safely…) push up; chaos words (crash, run over, drunk,
sideways, school zone, texting, "200 mph"…) push down. Score maps to
APPROVED (≥3) · LEARNER'S PERMIT (1–2) · RETAKE THE TEST (−1…−2) ·
DENIED (−3…−4) · BANNED FROM THE ROAD (≤−5). Neutral/off-topic/compliment
comments (score 0) get a forced funny verdict (learner/retake by name hash).
4 original reaction + 4 joke lines per tier, seeded variety. Mya's expression
(pleased/shocked/horrified), Felix's thumbs up/down and the stamp colour
follow the tier; banned gets a sad trombone, approved a fanfare.

## Streamer controls / settings

Buttons: ⏭ Next driver (force), 📍 Next location, 🔊 sound, 🗣 voice, ↺ reset.
Query params: `?sim=1` simulator, `?clean=1` hides streamer row + session
strip for clean OBS capture, `?verdict=<ms>` pick interval, `?theme=<ms>`
rotation interval, `?attract=<ms>` idle delay. Verdict counts, donator totals
and current location persist in localStorage (7 days); reset clears them.
Session strip shows verdicts / approved / banned / waiting / likes.

Cast: Mya (instructor, cap + blazer + glasses, mouth animates while reading,
stamp paw raised on card), Tilly the nervous turtle student (L plate, steering
wheel, sweat drops), Felix the cool fox examiner (sunglasses, clipboard).
