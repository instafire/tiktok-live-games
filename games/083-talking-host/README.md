# Talking Host — TikTok LIVE Game

A talking host character, **Nova**, hosts the LIVE: she works
through a comment queue, reads each commenter's name, shows their
photo and comment as a caption card, and answers out loud with
word-by-word captions and a mouth that moves with every word.
Gifts jump the queue, earn shout-outs, and switch her look; likes
fill a hype meter; she fills silence with scripted lines so she
never dead-airs.

## ⚠️ Offline deviation — no AI, no TTS, no network

The source concept is a real-time AI avatar: an LLM picks and
answers comments, a streaming TTS provider voices them, and viseme
lip-sync drives a 3D character. **This build is fully offline** and
deliberately ships none of that:

- **Answers** come from keyword-aware scripted templates (greeting /
  question / compliment / joke request / sad / bye / sing-dance /
  fallback) that reference the commenter's name and quote a
  sanitized snippet of their comment. There is no language model.
- **Voice** is WebAudio synth blips via `TikLive.audio` — one tone
  per word, pitch varying with the word like intonation. It is a
  cartoon "talking" sound, not speech.
- **Lip-sync** is a CSS/SVG mouth that opens and closes per word,
  timed to the captions, not phoneme-driven.
- **Looks**: the source cites 28 host looks; this build ships **8**
  CSS colour/costume variants (Neon Pop, Ocean Breeze, Golden Hour,
  Mint Fresh, Crimson Star, Lavender Dream, Sunset DJ, Ice Queen),
  each with its own hair/outfit/accent/hat and studio backdrop.
  Adding more is one entry in `SETTINGS.looks`.

Everything else from the prompt — queue, gift jumps, shout-outs,
look switching, hype meter, batched greetings, profanity filter,
idle filler — is implemented for real.

## How to play (viewers)

- **💬 Comment anything** — it enters the answer queue automatically
  (no join word). Nova reads your name, shows your photo and
  comment, and answers you. One pending comment per viewer; queue
  capped at 20, oldest dropped with an on-screen note.
- **❤️ Likes** — every batch of 50 adds +1 hype and Nova reacts
  (dance/wave). A full hype meter (10) triggers a special
  performance line and resets.
- **🎁 Small gift** — your pending comment jumps to the front of the
  queue (or a thank-you line if you wrote none).
- **🎁 Medium gift** — a personalised shout-out plus a hype reaction
  (+2 hype).
- **🎁 Large gift** — Nova switches look/costume immediately and
  performs a special bit for you next line (+3 hype).
- **🔁 Share** — your name is read out in the next host line.
- **➕ Follow** — Nova welcomes you by name.
- **Join** — new joiners are greeted in batches ("welcome, Sara,
  Omar, and 3 more"), not one by one.
- **Banned words** — a comment containing one is never spoken; it is
  shown masked (`***`) in the feed/caption and Nova replies with a
  keep-it-friendly line instead.

## Input → action table

| Input | Effect | Notes |
|---|---|---|
| Comment | Queued; answered by name with captions + lip-sync | Cap 20, one pending per viewer |
| Like (per 50) | +1 hype, host reaction | Full meter = performance |
| Gift small (1–99) | ⏭️ Queue jump | Or thank-you line |
| Gift medium (100–499) | 📣 Shout-out + hype reaction | +2 hype |
| Gift large (500+) | 👗 Look switch + special bit | +3 hype; 8 looks built in |
| Share | Name read-out next line | Priority queue slot |
| Follow | Welcome by name | Priority queue slot |
| Join (room entry) | Batched greeting | 3s batch window |

All values are suggested defaults (not stated on the source page)
and editable in `SETTINGS` at the top of `game.js`. Queue order is a
setting: `queueOrder: 'oldest'` (default), `'newest'`, or
`'random'` — gift jumps always go first.

## The loop

Comment arrives → queue → Nova selects → she speaks the answer with
lip-sync and word-by-word captions → reaction → next comment. No
rounds, no win/lose: it is a host overlay. Gift jumps and
shout-outs interrupt at the next natural pause, never mid-word. If
the queue empties, idle filler lines (questions for chat, jokes,
gift explainers) keep her talking. Look, hype, answered count and
top talkers persist across disconnects; the queue persists in
memory through a connection blip.

HUD: host name, current look, queue count (+ speaking indicator),
hype meter, answered count, caption card with the current
commenter's name/photo/comment, slim up-next queue list,
top-talkers leaderboard and the host feed.

## Edge cases

- **Empty room** — scripted openers, chat questions and jokes on an
  idle timer; Nova never dead-airs, including an opening line on
  load.
- **Spam/abuse** — profanity/banned-word filter (never spoken, shown
  masked), one pending comment per viewer, `blockedUsers` list.
- **Queue flood** — cap 20 enforced; overflow drops the oldest
  non-jump item with an on-screen note.
- **Voice failure** — there is no external voice to fail; if audio
  is muted/blocked the captions and lip-sync carry the line
  (captions-only fallback by construction).
- **Disconnect** — queue, look and hype persist; speech pauses only
  via the engine's reconnect handling.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: host name, queue cap and
order, one-pending rule, speaking pace, idle-filler interval, join
batch window, likes-per-hype and hype target, hype per gift tier,
the looks list and starting look, banned words, blocked users,
answer-style label.

## How to test

```bash
bash tests/run-all.sh 083-talking-host
```

Or open `http://127.0.0.1:8901/games/083-talking-host/?sim=1` and
use the simulator panel.

## Test sequence (`tests/sequences/083-talking-host.json`)

Join (batched greeting), a greeting comment, a question comment, a
compliment comment, 50 likes for hype, a joke request, a small gift
jumping that comment to the front, a medium-gift shout-out, a
large-gift look switch, a share name read-out, a follow welcome, a
banned-word comment (filtered, never spoken), and a final greeting —
driving answered lines, a queue jump, a shout-out, a look change and
the filter.

## Judgment calls

- **Offline templates + synth blips** instead of AI/TTS — see the
  deviation box above. This is the headline judgment call.
- **8 looks, not 28** — each look is a full colour/costume/backdrop
  variant; the list is a setting so more can be added in one line
  each.
- **Queue order** defaults to oldest-first (fairest for chat);
  newest/random are settings. Gift jumps, shout-outs and look bits
  always pre-empt at the next line boundary.
- **Share/follow lines** take a priority slot (next line) rather
  than waiting behind the full comment queue, matching "read out in
  the next host line".
- **Banned-word reply**: Nova still answers the viewer by name with
  a friendly redirect, so the filter is visible but not a silent
  drop; the banned text itself is only ever shown masked.
- **Test scale**: speech pace 190ms/word (real: 340ms), idle filler
  3.5s (real: 12s) so the harness hears several full lines and the
  look switch; real values are in the settings comments.
- **Music**: no audio files ship (offline rule); the synth blips are
  the voice, plus gift chimes and hype fanfares.
