# City Tram — TikTok LIVE Game

A charming stylised tram ride through a scrolling city street. Viewers
board with their photo, likes are the gas, the tram stops at every
station, and the No. 1 passenger drives.

## How to play (viewers)

- **Comment `RIDE`** — boards the tram (visible through the windows
  with photo + name, plus a stamp at every station reached). One seat
  per viewer; 30 visible passengers, the rest shown as "+N riders".
- **❤️ Likes** — gas. +1 gas per like; the tank holds 100 and burns
  2/second while moving, so the chat must sustain ~2 likes/second.
- **🎁 Small gift** — fuel can, +25 gas.
- **🎁 Medium gift** — express pass: the tram skips the next station
  stop (no dwell, straight on — the station still counts and stamps
  are still earned).
- **🎁 Large gift** — golden tram skin for 60s + 100 gas.
- **🔁 Share** — +10 gas. **➕ Follow** — boards immediately + 10 gas.
- **Join / other comment** — waits at the next station, invited to
  type `RIDE`.
- **Driver** — the viewer with the most likes in the current leg is
  shown in the driver's cab and named on screen (setting:
  `driverRule` — most likes / top gifter / first boarder; ties go to
  the earlier boarder).

## The loop

Depart when gas is above 10 → travel one leg → arrive, doors open,
station card shows, every rider earns a stamp → depart again. After
the 8th station a route-complete celebration plays and the route
restarts in a new city theme (auto-rotating London → Bangkok →
Toronto → Tokyo, each with its own station names, signage language
and tram livery).

## Edge cases

- **Empty tank** — the tram coasts to the next station at reduced
  speed and waits there until likes refill the tank above 10. No
  game over; the journey pauses, it does not end.
- **Empty room** — autopilot gas trickle (1.5/s) keeps the tram
  touring, with three NPC passengers (Momo, Pip, Suki) visible.
- **Disconnect** — the tram freezes in place; gas and passengers are
  preserved and it resumes on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: boarding word,
city theme (`auto` rotates per route, or pin one city), stations per
theme, gas capacity / consumption / like value, gift effects, golden
skin duration, passenger cap, driver rule, stall and autopilot
rates, leg travel time.

## How to test

```bash
bash tests/run-all.sh 039-city-tram
```

Or open `http://127.0.0.1:8901/games/039-city-tram/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/039-city-tram.json`)

Covers: join, `RIDE` boarding (two viewers), likes (gas + driver
race), small / medium / large gifts (fuel can, express pass, golden
tram), share, follow (boards immediately), a platform comment
(waiting), and more likes. The harness asserts gas, passengers,
driver, station progress and gift counters change.

## Judgment calls

- **Leg time is 6s in the test default** (`legDurationMs: 6000`) so
  the harness can see station arrivals; the prompt suggests 20–40s
  per leg for a real stream — set it there.
- **"Stalls at the current station"** is implemented as coasting to
  the next station on an empty tank and waiting there for gas, so
  the tram is never left stranded mid-street with its doors closed.
- **Express pass** skips the dwell (the stop), not the station
  itself — the station still counts toward route progress and
  stamps are still earned.

## Deviation from the prompt

The prompt recommends Unity/Godot for a 3D tram. This build is a
**canvas-drawn stylised tram** — detailed passengers (faces, hair,
outfits, expressions, waving; photo when provided) in lit windows,
capped driver in the cab, opening doors, destination blind, layered
parallax city with per-city landmark + shopfronts, platform foreground
(waiting riders, bench, pigeons, route-progress dots), particles and
floaters on board/like/gift/share/arrive — no external assets, works
fully offline.
