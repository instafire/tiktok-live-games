# AI Girl — TikTok LIVE Game

**Mia** "checks the profile" of every gifter and delivers a playful
verdict — **💘 MY TYPE** or **🙈 NOT MY TYPE** — with a photo card,
a thinking beat, a spinning compatibility meter, a verdict banner and
a spoken reaction. A visible tally, a streak counter and a periodic
"type of the hour" ceremony keep the banter going. No win/lose: the
session runs until the streamer ends the LIVE.

## ⚠️ Offline deviation — no AI, no TTS, no network

The source concept is a stylised 3D/AI girl with real voice lines
(pre-recorded/TTS) reacting to each gifter's profile. **This build is
fully offline** and deliberately ships none of that (same pattern as
083 Talking Host):

- **Reactions** come from keyword-aware scripted templates
  (greeting / compliment / joke / sad / bye / sing-dance / question /
  fallback, plus 3 verdict lines per outcome) that name the
  commenter. There is no language model and no external AI API.
- **Voice** is WebAudio synth blips via `TikLive.audio` — one tone
  per word, pitch varying with the word. Cartoon "talking" sound,
  not speech; no TTS requirement.
- **Lip-sync** is a canvas mouth toggling per word, timed to
  word-by-word on-screen captions.
- **Character** is a canvas-drawn girl (6 looks: hair/outfit/accent/
  drawn hat/skin, mood faces/poses, idle bob/blink/wave) in a
  pink/purple studio set (heart arch, marquee bulbs, disco ball,
  spotlights, speakers, audience) — not 3D or photo-real.
  Gifts drive her outfit/mood/look: small gift = sparkle accessory +
  happy mood, medium = outfit/look cycle, large/VIP = full new look
  + crown + heart burst.
- **Verdict** is weighted chance only (`verdictTypeWeight`, default
  50/50) with a meter-spin animation, so it reads as playful luck —
  never based on appearance, gender, age or any personal attribute.
  Only the public display name/photo are shown.

Everything else from the prompt — FIFO check queue, VIP checks,
"check me" free queue, like kisses, chat strip, welcome waves,
tally/streak, type-of-the-hour, banned-word filter, idle filler — is
implemented for real.

## How to play (viewers)

- **🎁 Any gift** — one profile check: Mia looks at your photo card,
  thinks, spins the compatibility meter, delivers the verdict.
  FIFO queue (5 visible; paid overflow is held and promoted, never
  dropped). Same-viewer gifts within 5 s merge into one check.
- **👑 Gift ≥ 500 coins** — VIP check: longer banner, crown, new
  look, bigger heart burst, "VIP verdict!" line.
- **💬 `check me`** — joins the free-check queue (streamer can
  disable; paid checks always go first).
- **💬 Any other comment** — lands in the "chat says" strip and Mia
  answers you by name from her templates (4 s per-viewer cooldown).
- **❤️ Every 200 likes** — Mia blows a kiss / waves (max one per 5 s;
  queued if she is mid-check).
- **➕ Follow / 🔁 Share** — wave + welcome by name.
- **Join** — greeted in batches, not one by one.
- **Banned words** — never spoken, shown masked (`***`), Mia replies
  with a keep-it-friendly line.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Gift small (1–99) | Profile check + sparkle accessory | FIFO, merge window 5 s |
| Gift medium (100–499) | Profile check + look/outfit cycle | |
| Gift large/VIP (500+) | VIP check + new look + crown + hearts | Threshold is a setting |
| Comment `check me` | Free-check queue | On/off setting; paid first |
| Comment (other) | Chat strip + named template reply | Banned-word filter |
| Like (per 200) | Kiss/wave | Max 1 per 5 s |
| Follow / share | Wave + welcome by name | |
| Join (room entry) | Batched greeting | 3 s batch window |

All magnitudes are suggested defaults (not stated on the source
page) and editable in `SETTINGS` at the top of `game.js`.

## The loop

Idle (filler lines, hair-bob animation, "send a gift" prompt) → gift
→ profile-check sequence (photo card, thinking mood, meter spin,
verdict banner, spoken reaction, hearts or playful head-shake) →
idle. Every 4 checks (test scale; 10 live) a **type-of-the-hour
ceremony** spotlights the most recent "my type" gifter with the
tally, then play continues. Tally can auto-reset hourly
(`tallyResetMinutes`, default 60). After 5 identical verdicts in a
row the next is forced to flip so the tally never looks rigged.
Tally/checks/look persist across disconnects via the engine store;
the queue persists in memory through a connection blip.

HUD: my-type vs not-my-type tally, streak, queue count, current
look, likes-to-kiss bar, compatibility meter, caption card, up-next
queue list, type board and chat strip.

## Edge cases

- **Gift spam** — visible queue cap 5, paid overflow held in an
  overflow queue and promoted (never dropped); same-viewer merge.
- **Empty room** — idle filler lines on a timer; opening line on load.
- **Verdict streaks** — forced variety after the configured cap.
- **Disconnect** — engine freeze/replay; state saved every 30 s.
- **Abuse** — banned-word filter + `blockedUsers`; kind mode on by
  default keeps every verdict playful, never insulting.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: girl name, verdict
weighting, seeded RNG on/off, streak cap, queue cap, merge window,
VIP threshold, free-check on/off + keyword, likes-per-kiss + kiss
cooldown, kind mode, speech/check pacing, milestone interval, tally
reset interval, idle interval, name/photo toggle, banned words,
blocked users, looks list.

## How to test

```bash
bash tests/run-all.sh 107-ai-girl
```

Or open `http://127.0.0.1:8901/games/107-ai-girl/?sim=1`.

## Test sequence (`tests/sequences/107-ai-girl.json`)

Join, a greeting comment, a small gift (check 1), 200 likes (kiss),
a `check me` free-queue entry, a medium gift (check 2, jumps the
free queue), follow + share welcomes, a banned-word comment
(filtered), a large VIP gift (check 4 after the free check), 200
more likes and a compliment — reaching the type-of-the-hour
ceremony at 4 checks with both verdicts on the tally (seeded RNG).

## Judgment calls

- **Offline templates + synth blips** instead of AI/TTS — see the
  deviation box. Headline call, same as Talking Host.
- **Queue cap vs paid gifts**: the prompt caps the queue at 5, but a
  paid gift must never vanish, so overflow waits in a held queue and
  is promoted as slots free; the HUD count includes it.
- **Gift-driven looks**: the prompt only specifies a longer VIP
  reaction; small/medium gifts also change accessory/outfit so every
  tier visibly does something.
- **Milestone ceremony**: no ending exists in the prompt, so the
  suggested "type of the hour" spotlight doubles as the periodic
  ceremony (every 4 checks at test scale, 10 live).
- **Seeded RNG** (`seededRng: true`, seed 1) makes verdicts
  deterministic for the harness (N/T/T/T over the sequence); flip it
  off for live randomness. Weighting is unchanged either way.
- **Test scale**: word pace 150 ms (real 300), look phase 650 ms,
  meter spin 900 ms (real 2.5 s), verdict hold 1.4 s (real 3 s) —
  a full check is ~5 s here vs the prompt's 10–20 s live.
- **Music**: no audio files ship (offline rule); synth blips, pops
  and fanfares only.
