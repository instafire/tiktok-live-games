# Slow Radio — TikTok LIVE Game

A late-night radio show: slow songs rotate from an on-screen song
list while every gift gets the gifter's portrait drawn live, stroke
by stroke, on the studio easel — name captioned, dedication read on
air, finished portrait hung on the gallery wall. No win/lose; the
show runs song by song until the streamer stops it.

## How to play (viewers)

- **🎁 Any gift** — your portrait joins the easel queue and is drawn
  live (canvas sketch in your avatar colour with your initial; your
  profile photo shows in the caption and gallery). Bigger tier =
  larger portrait, bronze/gold frame, longer draw. The queue is
  visible ("drawing next: [name]"); simultaneous gifts queue in
  gift-value order, then arrival order. One portrait per gifter at a
  time — a repeat gift upgrades your queued portrait instead of
  duplicating it.
- **💬 Comment a song title** from the on-screen list (e.g. `Velvet
  Rain`) — registers a request; the most-requested song plays next.
  One request per viewer per song; repeats are ignored.
- **💌 Comment `for [name] …`** (or `dedication: …`) — a dedication.
  It attaches to your queued/current portrait and is read on air
  when the portrait is shown; without a portrait it shows in the
  dedication banner and waits for your gift.
- **❤️ Likes** — every batch of 10 raises the signal-strength meter,
  which brightens the warm glow on the portrait; signal slowly
  decays.
- **🔁 Share / ➕ Follow** — signal boost (+ welcome mention).
- **Join** — soft welcome chime, no portrait.
- No free portrait queue is stated on the source page, so none is
  invented: `freePortraitQueue` defaults **off** (commenting
  `portrait` explains gifts). The streamer can enable it.

## Input → action table (suggested defaults — not stated on page)

| Input | Effect |
|---|---|
| Gift small (1–99) | Portrait, wood frame, standard draw |
| Gift medium (100–499) | Portrait, bronze frame, longer draw |
| Gift large (500+) | Larger portrait, gold frame, longest draw + star burst |
| Comment (song title) | Song request (one per viewer per song) |
| Comment (`for …`) | Dedication, read with your portrait |
| Like (per 10) | +6 signal strength, brighter portrait glow |
| Share / Follow | +8 signal, welcome mention |
| Join | Welcome chime |

## Show loop

Song plays (progress bar on top) → portrait draws in time with the
show → dedication shows on air → finished portrait moves to the
gallery wall → next queued portrait / next song (most-requested
first). If the queue is empty the easel draws a decorative portrait
(moon over the studio / skyline / host) so it is never idle. The
streamer can skip songs, mute, and pick the **portrait of the
night** from the gallery (highest-value finished portrait).

## Edge cases

- **Spam** — one portrait per gifter at a time (upgrades, no
  duplicates), one song request per viewer per song, likes batched,
  share cooldown, queue cap.
- **Empty room** — decorative portraits and the rotating song list
  keep the show alive.
- **Tie** — queue order is gift value, then arrival.
- **Disconnect** — song and portrait clocks freeze; queue, gallery
  and song index persist and resume.
- **Un-fetchable avatar** — initial-in-colour fallback everywhere;
  the canvas portrait is drawn from name colour + initial by design.
- **Music rights** — no tracks ship. The song list is original
  placeholder titles for the streamer to replace with licensed or
  original music; only soft synth notes play.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: song list, song length,
portrait draw time and frame per tier, free portrait queue on/off,
dedication length cap, signal effects, gallery size. On-screen
buttons: mute, next song, pick portrait of the night.

## How to test

```bash
bash tests/run-all.sh 074-slow-radio
```

Or open `http://127.0.0.1:8901/games/074-slow-radio/?sim=1`.

## Test sequence (`tests/sequences/074-slow-radio.json`)

Join chime, a song request, a dedication, a small gift (portrait
starts, dedication attached), a second request, a repeat request
no-op, likes (signal up), medium and large gifts (queued in value
order), share, follow, another dedication + small gift, likes, a
plain comment and a final medium gift. Test-shortened draw times
mean finished portraits land in the gallery inside the harness
window.

## Judgment calls

- **Request/dedication format** is not stated on the source page;
  "comment the song title" and "for [name]" are the suggested
  defaults, shown on screen.
- **Gift mapping** is the prompt's suggested default (larger tier =
  larger portrait, gold frame, longer dedication), all settings.
- **Test scale**: songs are 9s (real: ~3.5 min) and portraits draw
  in 3.2–6s (real: roughly one song) so the harness genuinely
  completes portraits into the gallery; real values are in the
  settings comments.
- **Portrait of the night** is a streamer button picking the
  highest-value finished portrait.

## Deviation from the prompt

The prompt imagines the viewer's photo drawn as a recognisable
sketch. Offline/CSS-canvas rule: the easel portrait is a **bold
canvas sketch** (avatar colour, initial, hatch strokes, name) drawn
stroke by stroke, with the real profile photo shown in the caption
and gallery when available. No external assets, no copyrighted
music.
