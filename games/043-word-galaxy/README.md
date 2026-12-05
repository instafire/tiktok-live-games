# Word Galaxy — TikTok LIVE Game

A chat word game under a starfield: viewers guess the hidden word of
a category in the chat, and likes, follows, shares and gifts reveal
letters. 10 words per game; the top scorer is the Word Champion.

## How to play (viewers)

No join needed — every viewer is already playing by commenting.

- **Comment the full word** — wins the round (+1 point), your name
  is shown. Case-insensitive, trimmed, accents stripped.
- **Comment a single letter** — if it is in the word, all its slots
  are revealed and you get +0.5 points. Wrong letters just shake
  the tiles. Letter guesses are rate-limited to 1 per 5s per
  viewer; an already-revealed letter earns nothing.
- **❤️ Every 10 likes** reveals one random unrevealed letter with
  a sparkle callout.
- **➕ Follow** reveals one letter immediately, naming the follower
  ("Omar's follow revealed 'O'").
- **🎁 Small gift** reveals 1 letter, **🎁 medium** reveals 2,
  **🎁 large** reveals half the word (or grants a first-letter hint
  callout — see the `largeGiftMode` setting).
- **🔁 Share** reveals 1 letter. **Join** has no effect.

## The loop

Category card + blanked letter tiles appear → chat guesses while
likes/follows reveal letters → correct guess, full reveal, or
timeout ends the word (the word is shown) → 3s intermission (5s
real) → next word. A game is 10 words; categories rotate through
Animals, Food, Countries, Movies, Sports and Space, and words are
ordered shortest-first so difficulty rises. At the end the Word
Champion is crowned, then a new game starts automatically.

## Edge cases

- **Empty room** — likes/follows still reveal letters and the timer
  reveals the word; the game never stalls.
- **Fully revealed with no guess** — the round ends with no winner.
- **Two correct guesses** — the first one processed wins; guesses
  after the round ends are ignored.
- **Reload mid-game** — the current word, its revealed letters and
  all points are serialised (6h window) and resume on reload.
- **Disconnect** — the timer pauses; revealed letters and points
  are preserved and resume on reconnect.
- **Normalisation** — guesses are lowercased, trimmed and
  accent-stripped before comparing, so `Café`, `CAFE` and ` cafe `
  all match.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: word lists per
category (add custom words freely), words per game, round timer,
intermission length, likes-per-reveal, follow-reveal on/off,
share/gift reveal counts, large-gift mode (`half` vs `hint`),
letter-guess scoring (flat +0.5 vs per-occurrence), letter-guess
cooldown, leaderboard size.

## How to test

```bash
bash tests/run-all.sh 043-word-galaxy
```

Or open `http://127.0.0.1:8901/games/043-word-galaxy/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/043-word-galaxy.json`)

Covers: join (no effect), 10 likes (exactly one letter revealed),
a correct single-letter guess (`a` in CAT, +0.5), a correct
full-word guess (`cat` wins round 1, +1), a guess during
intermission (ignored), a wrong letter (`z` in DOG — shake, no
reveal), a correct letter (`o`), follow (reveals a letter, naming
the follower), share (reveals a letter), small / medium / large
gifts (reveal 1 / 2 / half), and 20 more likes. The shortened test
round timer lets the harness see a word advance.

## Judgment calls

- **Round length is 12s in the test default**
  (`roundLengthMs: 12000`) so the harness sees a timeout/advance;
  the real stream value is 60s — set it there. Intermission is 3s
  (real 5s) for the same reason.
- **Large gift reveals half the word** by default
  (`largeGiftMode: 'half'`, ceil of length/2). The prompt's other
  option — a first-letter hint callout — is available by setting
  `largeGiftMode: 'hint'`.
- **Letter-guess scoring is flat +0.5** by default
  (`letterPointsMode: 'flat'`); set it to `'perOccurrence'` for
  +0.5 per revealed slot.
- **Word order is deterministic** (categories rotate, words sorted
  by length) rather than random, so the streamer — and the test
  sequence — can rely on it; edit the word lists to change the
  words.

## Deviation from the prompt

The prompt is already a web game (typography + state, no 3D). The
space backdrop is **CSS-drawn**: a generated starfield, a planet,
and a rocket that drifts closer as letters are revealed, with
glowing letter tiles — no external assets, works fully offline.
