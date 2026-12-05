# Temple Blessing — TikTok LIVE Game

A calm temple hall where viewers kneel in prayer before a golden
Buddha and every gift becomes a visible offering that earns the
sender a blessing. No competitive win/lose and no fail state: an
endless devotional session — offerings climb a devotion meter,
milestones trigger ceremonies, a session goal triggers a grand bell
ceremony and reset, and each blessing round crowns a Temple Patron.

## Join flow

No join keyword is stated on the source page. Suggested default
implemented: **joining is automatic** — any viewer who gifts, likes
or comments appears as a kneeling figure (photo + name) in the
hall. Followers take the front row; room joins fade in at the back.
Repeat joins are no-ops (one figure per viewer).

## Input → action table (suggested defaults — not stated on page)

| Input | Effect |
|---|---|
| Gift small (1–99) | 🪔 One incense stick lit at the altar, name banner, +2 devotion |
| Gift medium (100–499) | 🪷 Lotus blooms in the pond + lamp lights on the steps, +5 devotion |
| Gift large (500+) | 🔔 Great bell rings, golden light washes the scene, personalised blessing banner with the sender's name + photo, +12 devotion |
| Like (per 10) | 💨 Incense-smoke puff, +1 devotion (batched — 50 rapid likes = one batched effect per 10, not 50) |
| Comment | 🧎 Figure bows once; prayer words (`bless`, `pray`, `peace`, `merit` — configurable) drop a lotus petal, +1 devotion |
| Share | 🏮 Sky lantern released, +1 devotion |
| Follow | 🧎 New front-row figure + welcome chime, +1 devotion |
| Join | ✨ Figure fades in at the back of the hall |

Rate limits: the bell rings at most once per 5 seconds (extras
queue), blessing banners show max 3 seconds each (queued), share
has a per-viewer cooldown.

## Loop and ceremonies

Viewer acts → offering animates → blessing delivered → devotion
climbs. At each devotion milestone (25/50/75/100% of the session
goal) a ceremony plays: candles, falling petals, bell. At 100% the
**grand bell ceremony** fires and the devotion/offering counters
reset for the next cycle. Blessing rounds (suggested 10 minutes)
crown the round's top gifter **Temple Patron**, highlighted beside
the Buddha until the next round; a tie shows both patrons.

## Edge cases

- **Empty room** — ambient worshipper figures (🤖) kneel in the
  hall, lanterns sway, the Buddha breathes, and a slow bell tolls
  every 60 seconds so the scene never looks dead.
- **Spam** — like-batching, bell queue, banner queue, share
  cooldown, figures capped and pooled (oldest non-patron leaves).
- **Tie** — equal top coins in a round crown both patrons.
- **Disconnect** — round and banner clocks freeze; devotion,
  offerings, ceremonies and patrons persist and resume.
- **Gift from a new viewer** — figure auto-joins and the offering
  always lands, even if they never commented.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: prayer words, gift→offering
devotion values, devotion goal, milestone fractions, ceremony
length, blessing-round length, bell cooldown, banner length, figure
cap, ambient worshippers, idle-bell interval, blessing templates,
and `spokenBlessings` (off by default; on = browser TTS reads each
blessing — the host can also read them aloud).

## How to test

```bash
bash tests/run-all.sh 076-temple-blessing
```

Or open `http://127.0.0.1:8901/games/076-temple-blessing/?sim=1`.

## Test sequence (`tests/sequences/076-temple-blessing.json`)

Join, prayer comments (petals), 50 batched likes (smoke), small /
medium / large gifts (incense, lotus+lamp, bell + blessing banner),
share lantern, follow front row, a repeat join no-op, more prayer,
likes and gifts. Test-shortened devotion goal and round length mean
milestone ceremonies, the grand bell reset and the Temple Patron
crowning all fire inside the harness window.

## Judgment calls

- **Join flow and gift mapping** are the prompt's suggested
  defaults (automatic joining; incense / lotus+lamp / bell), all
  editable settings.
- **Devotion values** (small 2 / medium 5 / large 12, likes and
  prayer +1) are invented to make the suggested milestone structure
  work; the session goal is 40 devotion in test scale (real:
  ~100 offerings).
- **Test scale**: blessing round 11s (real: 10 minutes) and
  devotion goal 40 so ceremonies and the patron crowning genuinely
  trigger in the harness; real values are in the settings comments.
- **Spoken blessings** default off (banner always shows); TTS is a
  setting so a quiet stream stays quiet.

## Deviation from the prompt

The prompt recommends a 3D temple (Unity/Godot). This offline build
is a **CSS/emoji stand-in**: golden Buddha and altar, swaying
lanterns, incense/lamp rows, lotus pond, kneeling photo figures
with bow animations, falling petals, rising lanterns and golden
bell washes — no external assets, fully offline. The figure cap is
24 visible (prompt's 100-figure stress test is a performance target
for the 3D build; the cap is a setting).
