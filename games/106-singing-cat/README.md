# 106 — Singing Cat

A cute animated cat performs on a small stage and sings a song, changes
costume, or reacts every time a viewer sends a gift. Reaction /
entertainment game — the prompt has no win/lose, so a configurable set
goal (songs per set) gives each set a finale ceremony with a top-3
gifters recap, then an encore set starts. The session otherwise runs
until the streamer ends the LIVE.

## How to play (chat)

| Input | Effect |
|---|---|
| Gift (small) | One song performance, gifter name + photo on stage |
| Gift (medium) | Costume change + song |
| Gift (large / ≥ `showstopperCoins`) | **Showstopper**: costume + dance + spotlight |
| Comment `sing` + language | Song request — most-requested language plays next (request mode) |
| Comment (other) | Floating hearts |
| Like | Every 100 likes = heart-eyes reaction, rate-limited |
| Follow | Welcome meow + name on the new-friends strip |
| Share | Confetti burst |
| Join | Prompted to gift (cosmetic) |

Performances queue FIFO (max 5 shown; overflow carries with a queued
badge, never dropped). Rapid gifts from one viewer coalesce into one
longer performance. Between gifts she idles — tail swish, blinking
bounce, occasional idle hum after a quiet stretch (fallback setting;
streamer **Sing now** pre-empts, gifts never trigger it). **Costume**
and **Mute** buttons for the streamer; mute silences audio while the
animation continues.

## Song library — 20 languages

One short **original** meow melody per language (English, Spanish,
French, German, Italian, Portuguese, Japanese, Korean, Hindi, Arabic,
Russian, Turkish, Dutch, Polish, Swedish, Thai, Vietnamese, Indonesian,
Greek, Ukrainian), each with flag, title, and on-screen meow lyrics.
The cat "sings" with a pitched meow-style vocal synth over the engine
audio bus. No copyrighted songs. A requested language with no song
falls back to a default song while the request still shows.

Costumes: 10-piece set (sunglasses, crown, bow tie, superhero, top hat,
flower, star, scarf, headphones, disco ball), rotated per gift tier.

## Settings

All suggested defaults are editable in `SETTINGS` at the top of
`game.js`: set goal, performance durations per tier, showstopper coin
threshold, queue max, coalesce window, likes-per-reaction + rate limit,
request mode/keyword, idle behaviour + idle-song fallback, name/photo
toggle, seeded RNG. Test-shortened values (3-song set, 1.5–2.7 s
performances) carry the real-stream values (20-song hour, 15–30 s
performances, 5 s coalesce, 3 s reaction limit) in comments.

## Deviation

The prompt suggests a cute cartoon 3D cat (Unity/Godot). This build is
a CSS/emoji stand-in: curtained stage, fairy lights, microphone,
spotlight showstopper, costume overlays, song title + language flag,
gifter banner, request list. Audio is engine synth only.

## Test

`bash tests/run-all.sh 106-singing-cat` — the sequence requests songs,
gifts small/medium/large (song → costume song → showstopper), triggers
a like reaction, follow meow and share confetti, and reaches the set
finale ceremony.
