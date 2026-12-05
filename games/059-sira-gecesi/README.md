# Sıra Gecesi — TikTok LIVE Game

A traditional Urfa sıra gecesi — also playable as a Romanian
șezătoare (`mode: 'romanian'`) — where viewers take a seat in the
rows and gifts bring the musicians, tea, food, a solo song and the
halay (or horă) circle dance. A warmth/joy meter rises with chat
activity and the evening levels up through its phases. No lose
condition; the evening closes at 100% warmth (or when the dance
phase's time cap runs out) and a new evening begins.

## How to play (viewers)

- **💬 Any comment** — takes a seat in the rows with your name +
  photo, once per viewer per evening; seats fill row by row behind
  the front row, latecomers stand at the back (shown in a roster
  line). Exact keyword is not stated on the source page, so any
  comment seats you by default; set `joinWords: ['JOIN', 'ME']` to
  require a keyword. Seating and chat add +1% warmth (chat on a 5s
  per-viewer cooldown).
- **❤️ Likes** — every 25 likes = +1% warmth (pooled across the
  room).
- **🎁 Gifts** — bring the gathering moments (mapping below).
- **🔁 Share** — +5% warmth and a seat.
- **➕ Follow** — takes a front-row seat near the musicians
  (+3% warmth when newly seated; an already-seated follower moves
  up if a front seat is free).
- **Join** — walks in (cosmetic; comment to sit).

## Input → action table

| Input | Effect | Magnitude / cooldown |
|---|---|---|
| Comment (any) | Takes a seat in the rows | Once per viewer per evening; +1% warmth on seating, +1% per chat comment (5s cooldown) |
| Like (tap) | Warmth/joy meter | Every 25 likes = +1% warmth |
| Gift small (1–99) | Tea served to the gifter's row | +4% warmth |
| Gift medium (100–499) | Food platter carried round, alternating with a musician joining | +10% warmth |
| Gift large (500–999) | Solo song (türkü / doină) performed for the gifter, labelled with their name + photo | +15% warmth |
| Gift very large (1000+) | Halay / horă circle dance, gifter leads (⭐ in the ring); jumps the evening to the finale | +25% warmth |
| Share | Warmth boost + seat | +5% warmth |
| Follow | Front-row seat near the musicians | +3% warmth when newly seated |
| Join (room entry) | Walks in | Cosmetic only |

Gift coins also count as contribution points (1 pt/coin; share 25,
follow 10) for the top-contributors leaderboard. Ties go to
whoever reached the score first.

## The evening loop

Guests arrive (0%) → music set (8%) → tea & food round (18%) →
solo song (30%) → circle-dance finale (42%) → closing screen at
100% warmth → new evening (seats, warmth and moments reset;
evening count and session totals carry over). Each phase advances
when its warmth threshold is reached, with a soft time cap so a
quiet room still moves on, and a 1.5s minimum so one big gift
cannot skip a phase instantly. The evening only starts once ≥1
real viewer is seated; before that the house guests sit and the
musicians wait. Switch `mode` between evenings to change the
room dressing, instruments, food/tea, solo form and finale dance
(bağlama/zurna + halay vs vioară/acordeon + horă).

## Edge cases

- **Spam** — seating is deduplicated per viewer; chat warmth is
  cooldown-limited; gift moments queue in arrival order.
- **Empty room** — three AI house guests (Hasan, Elif, Meryem)
  sit in the rows and two musicians are present; AI guests never
  appear on the leaderboard.
- **Rows full** — seat cap 24 (4 rows × 6); extra guests stand at
  the back and are listed.
- **Disconnect** — the phase timer freezes; seat list, phase and
  warmth are saved (on events and every 30s) and restored on
  reconnect/restart.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: Turkish/Romanian mode,
join words, seat cap and seats per row, likes-per-warmth, warmth
per input, the full gift→moment mapping (including the
very-large threshold and whether medium gifts alternate
food/musician), phase warmth thresholds, phase time cap and
minimum, closing length, auto-advance on/off, musician counts,
AI guests.

## How to test

```bash
bash tests/run-all.sh 059-sira-gecesi
```

Or open `http://127.0.0.1:8901/games/059-sira-gecesi/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/059-sira-gecesi.json`)

Join, three comments seating guests, 50 likes (+2% warmth), a
small gift (tea for the row), a medium gift (food platter), a
large gift (solo song for the gifter), share (+5%), follow
(front-row seat), another seating comment, 50 more likes.
Warmth crosses every phase threshold inside the harness window,
so the screenshot shows the halay finale with the dance ring,
solo dedication, trays and a full leaderboard.

## Judgment calls

- **Gift→moment mapping** is not stated on the source page; the
  prompt's suggested mapping is implemented as settings. The
  engine's large tier (500+) is split at `veryLargeCoins: 1000`
  so 500–999 = solo song and 1000+ = circle dance with the gifter
  leading, exactly as suggested.
- **Medium gifts alternate** food platter / musician joining
  (`mediumAlternates`), since the prompt assigns medium both jobs
  ("food platter / a musician joins"); set it false for food only.
- **Join keyword**: any comment seats the viewer (suggested
  default); `joinWords` can require `join`/`me`.
- **Phase thresholds** (8/18/30/42%) are set so a lively room
  reaches the finale in one sitting; the phase time cap is a
  test-friendly 45s — real stream 3 min (`phaseCapMs: 180000`).
  Closing screen 8s (real 30s).
- **Warmth sources** beyond the table (seating +1%, chat +1%,
  follow +3%) implement "warmth rises with chat activity" as
  editable settings.
- **Music**: no audio files ship (offline rule); the engine synth
  plays respectful pops/fanfares for moments. A streamer-supplied
  royalty-free track can play under the OBS source.

## Deviation from the prompt

The prompt calls for realistic 3D (Unity/Godot). This build is a
**canvas stand-in**: a lamplit Urfa room with arched night windows,
tapestry and shelves, musicians playing bağlama/zurna/davul/keman/
ney (or the Romanian set), guests seated cross-legged on cushions
in four rows with tea tables, and a hand-in-hand halay/horă ring
with stepping dancers, music-note/heart/confetti particles and
reaction bubbles — original art, no external assets, fully offline.
