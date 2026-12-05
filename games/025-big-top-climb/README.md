# Big Top Climb — TikTok LIVE Game

First-person circus parkour: the streamer jumps drum to drum toward the
glowing exit while the brass band plays. When a viewer stops the music the
whole world drains to grey and the Hush Clown comes for you.

## How to play (viewers)

- **🎁 Gift (100+ coins, medium or large)** — stops the music, turns the
  world grey and summons the Hush Clown. The stopper's name is announced
  on screen. Per-viewer cooldown 60s, global cooldown 20s — one user
  can't chain stops, and stops can't fire constantly.
- **🎁 Any gift while the music is stopped** — restarts the band and
  drives the clown away. Medium gifts banish the clown a little longer,
  large gifts longer still.
- **🎁 Small gift (< 100 coins) while the music plays** — +2 to the music
  meter, thank-you shout-out; it does not stop the music.
- **❤️ Likes** — build the music meter (batched); when it fills while
  the music is stopped, the band restarts.
- **💬 Comment containing "music"** — +5 to the music meter
  (`SETTINGS.commentCountsTowardMeter` / `musicKeyword`).
- **Follow** — +5 beats to the music meter.
- **Share / Join** — shout-outs only.

## The loop

Band plays → streamer jumps drum to drum (JUMP button or Spacebar) →
viewer stops the music → screen desaturates, clown appears at the top of
the frame and advances on an ~8s countdown → chat restarts the music
(gifts / likes / "music" comments) before the countdown ends, or the
clown pushes the player off a drum → reach the glowing exit to win the
run → next run is longer (more drums) and the clown countdown is shorter.

## Lives, falling, losing

- **3 lives per run** (`SETTINGS.livesPerRun`). Falling costs a life and
  restarts from the last drum.
- Jumping while the music is stopped is risky: a 25% slip chance
  (`SETTINGS.slipChanceStopped`) — the silent drums are slippery.
- If the clown's countdown reaches zero, the clown pushes the player
  off: one life lost, band resumes. Lose all 3 lives and the run resets.

## Streamer controls

JUMP button (or Spacebar) advances one drum. Edit the `SETTINGS` object
at the top of `game.js`: music-stop gift threshold and cooldowns
(global default 20s), clown countdown length and per-run shortening,
lives per run, base drum count + growth per run, like/comment/follow
contributions to the music-restart meter, music track selection, and
clown scare intensity (`full` / `mild` — mild drops the dissonant sting
and giggle).

## Audio

Upbeat circus band loop (WebAudio synth melody, no audio files), drum
boings on jumps, dissonant sting + giggle when the music stops, clown
footsteps implied by the countdown, fanfare at the exit.

## Edge cases

- Music-stop global cooldown (20s) and per-user cooldown (60s); a
  second stop gift inside the window is refused with a feed note.
- Empty room: music never stops on its own; the streamer can jump the
  whole course alone.
- Disconnect: the countdown and jumps pause; on reconnect the player
  resumes on the last safe drum with the band playing (progress saved
  to local storage for up to 10 minutes).

## How to test

```bash
bash tests/run-all.sh 025-big-top-climb
```

Or open `http://127.0.0.1:8901/games/025-big-top-climb/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/025-big-top-climb.json`)

Covers: join, a "music" comment, likes (music meter), a medium gift
(stops the music, spawns the clown), more likes, a small gift while
stopped (restarts the band), a large gift inside the global cooldown
(refused — cooldown respected), follow, share, and a plain comment.

## Judgment calls (decided for this build)

- The prompt left the exact "stop the music" input unstated. Default:
  any gift of 100+ coins (medium tier and up) stops the music; the
  threshold is `SETTINGS.musicStopMinCoins`.
- One gift tier does two opposite jobs (stop vs restart) depending on
  state: a gift while the music plays and meets the threshold stops it;
  any gift while the music is stopped restarts it. No tier is assigned
  both jobs at the same time.
- No join keyword — the streamer plays, chat controls the music threat.
- Clown countdown ~8s, shortening 1s per completed run (floor 4s).
