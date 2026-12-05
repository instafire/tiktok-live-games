# Spray Wall — TikTok LIVE Game

A street painter sprays each viewer's portrait onto a big brick
wall, dot by dot, turning the chat into a growing mural. There is
no win or loss — it is a continuous portrait game. Each finished
portrait (photo dots, or a bold stencil initial when no photo can
be loaded) gets the viewer's name sprayed beneath it, a clear-coat
shine seal, and stays on the wall; the painter moves to the next
viewer in the queue. When the wall fills, a gallery snapshot is
saved and a fresh wall starts (or the oldest portraits fade —
setting). The session ends when the streamer stops it.

## How to play (viewers)

- **💬 Comment `me`** (exact keyword from the source page,
  case-insensitive; `me!` also works) — join the free queue. Your
  queue position is shown in the UP NEXT strip ("You are #4").
- **➕ Follow** — join the free queue.
- **🔁 Share** — join the free queue and move one place up
  (sharing while already queued also moves you up one).
- **👆 Tap / like** — listed as a join route on the source page,
  but **off by default** so casual tappers don't flood the queue:
  set `tapToJoin: true` and a like burst of `tapToJoinBurst`+
  from a new viewer queues them. Likes always speed up spraying.
- **🎁 Gifts** — jump the queue for bigger colour portraits
  (table below). Gifting while queued upgrades your entry;
  gifting while you are being sprayed upgrades the live portrait.
- **Join** — welcome flash with your name + photo, no queue effect.
- One queue entry per viewer at a time; repeat `me` while queued
  just reports your position.

## Input → action table

Gift mapping is not stated on the source page beyond "gifts jump
the queue for bigger colour portraits" — the mapping below is the
prompt's suggestion, exposed as settings.

| Input | Effect |
|---|---|
| Comment `me` | Join the free queue (position shown) |
| Follow | Join the free queue |
| Share | Join + move one place up (or move up one if queued) |
| Like | Batched spray-speed boost (decays over time) |
| Like burst (if `tapToJoin` on) | New viewer joins the queue |
| Gift small (1–99) | Queue jump, colour portrait, standard size |
| Gift medium (100–499) | Queue jump, larger portrait + colour splash |
| Gift large (500+) | Queue jump, largest portrait, gold outline + spotlight |
| Join (room entry) | Welcome flash only |

Simultaneous gift jumps resolve by gift value, then arrival order.

## The painting loop

Take the next viewer → their photo is sampled into an 18×18 dot
grid (prompt suggests 24×24 max; coarse reads better at phone
size) → the painter sprays dots in a shuffled sequence with mist
particles → the name is sprayed beneath letter by letter → a
shine sweep seals it → it stays on the mural and the next viewer
begins. A progress ring in the top bar shows dots placed vs
total; the queue strip shows the next 5 with names, photos and
positions; HUD shows portraits completed, queue count, wall
number and current spray speed. If the queue is empty the painter
works on a decorative streamer piece (★ stencil) so the wall is
never idle — a joining viewer pre-empts it instantly.

**Avatar failures:** the photo is loaded with CORS and sampled on
a canvas; any failure (no photo, load error, timeout, tainted
canvas) silently falls back to spraying the viewer's initial in a
bold colour-gradient stencil. No console errors on any path.

## Edge cases

- **Spam** — one entry per viewer, likes batched by the engine
  like meter, gift effects queued through the engine action queue.
- **Empty room** — decorative streamer portrait keeps spraying.
- **Wall full** — `wallFullMode: 'fresh'` (suggested default)
  saves a gallery snapshot count and starts a fresh numbered
  wall; `'fade'` fades the oldest portraits instead. Capacity is
  by portrait count and by physical fit on the canvas.
- **Disconnect** — queue, completed portraits (with their dot
  grids), counts and wall number persist via the engine store
  and restore on reconnect/restart.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: join keyword,
tap-to-join on/off + burst size, dot grid size, spray speed,
like speed-up ratio/cap/decay, naming/sealing times, gift →
portrait-size mapping and portrait pixel sizes, queue display
count, wall-full behaviour and capacity, streamer name for the
decorative piece, photo timeout.

## How to test

```bash
bash tests/run-all.sh 067-spray-wall
```

Or open `http://127.0.0.1:8901/games/067-spray-wall/?sim=1`
and use the simulator panel (comment `me` to join).

## Test sequence (`tests/sequences/067-spray-wall.json`)

Join (welcome flash), `me` / `ME` / `me!` joins, follow join,
share join + move-up, like bursts (spray speed), small / medium /
large gifts (queue jumps at standard / large+splash / XL+gold),
a non-keyword comment (no join), a share from a queued viewer
(move up one), more joins and a final small gift. The sequence
finishes several portraits inside the harness window, so the
screenshot shows completed named portraits on the brick wall, the
next portrait mid-spray with its progress ring, and the UP NEXT
queue strip with positions.

## Judgment calls

- **Gift → size mapping** is the prompt's suggestion (small =
  standard colour, medium = larger + splash, large = largest +
  gold + spotlight), all editable. No opposite-job tier conflict
  was encountered.
- **Spray speed** is test-friendly at 120 dots/s so the harness
  completes portraits; set 45 for a real stream (~7s a portrait).
- **Share move-up** also applies to a brand-new sharer (join,
  then swap one place up), per the suggested table.
- **Decorative piece** paints in the next free wall slot (hero
  centre slot if the wall is full) and is not counted as a
  completed portrait or saved to the gallery.
- **Audio** is the engine synth (can pops, completion chime, gift
  fanfare); no audio files ship (offline rule). A streamer track
  can play under the OBS source.

## Deviation from the prompt

The prompt calls for a 3D painter character (Unity/Godot). This
build is a **detailed 2D canvas stand-in** (graphics redo): night
alley scene with string lights, rooftops, posters and pavement;
a canvas painter character (hoodie, backwards cap, expressions,
spray-can arm aimed at the active dot) on a rolling scaffold;
waiting queue viewers as waving characters on the pavement;
dot-grid portraits with tape corners, paint drips and name
plates; mist/confetti/heart particles — no external assets,
works fully offline.
