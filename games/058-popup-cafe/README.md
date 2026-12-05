# Pop-Up Café — TikTok LIVE Game

A cozy cat café where viewers walk in as customers with their name and
photo, order by commenting menu items, put on aprons to help serve,
and pet four café cats (Miso 🐈, Pepper 🐈‍⬛, Mochi 🐱, Biscuit 😺).
Orders served grow the café from a kiosk to a small café, a café, and
finally a big café — each stage adds tables, unlocks a menu item and
a new cat corner. No lose condition; an order that waits too long
leaves unserved and the rating dips briefly.

## How to play (viewers)

- **Any comment** — walks in and sits at a table as a customer (once
  per viewer).
- **Comment a menu item** — places an order on the ticket rail:
  `latte` ☕ $5, `cake` 🍰 $6, `matcha` 🍵 $6, `croissant` 🥐 $4 to
  start; `bubble tea` 🧋, `cocoa` 🍫, `parfait` 🍨 and `waffle` 🧇
  start locked and unlock via medium gifts and growth stages. One
  order per viewer at a time.
- **Comment `help`** — puts on an apron and becomes a helper. Each
  helper cuts cooking time by 25% (multiplicative), max 3 active.
- **Comment `pet <cat name>`** (or just `pet`) — pets that cat: purr
  animation, hearts, cozy meter up. 5s per-viewer cooldown.
- **❤️ Likes** — every 20 likes a cat purrs with heart particles and
  the cozy meter rises.
- **🎁 Gifts**:
  - Small (1–99): a priority order for the gifter, served first
    (bumps their existing order to the front if they have one).
  - Medium (100–499): a cat treat (a cat purrs) + unlocks the next
    menu item.
  - Large (500+): café upgrade progress (+3 growth points) and a cat
    does a backflip trick.
- **🔁 Share** — brings in a new AI guest who sits down and orders.
- **➕ Follow** — walks in already seated with a cat on their lap.
- **Join** — peeks through the café door (cosmetic).

## The loop

Customers arrive → orders land on the ticket rail → orders are cooked
one at a time (auto mode: staff serve on a timer, sped up by helpers;
manual mode: the streamer clicks **Cook next order** or presses **C**)
→ orders served earn money, cozy and growth points → growth stages
unlock (Kiosk → Small Café → Café → Big Café). An order waiting over
60s (`patienceMs`) leaves unserved: a missed order, rating −0.2
(recovering +0.05 per served order, cap 5.0). The café persists
across the stream — stage, customers, helpers, order queue, menu
unlocks and totals are saved and restored on reconnect/restart.

The four cats roam between favourite spots (sunny window, bookshelf,
counter cushion, plant corner…) and react to pets, treats, likes and
tricks. The cozy meter rises with purrs and served orders and decays
slowly to a floor.

## Edge cases

- **Order spam** — one order per viewer at a time; repeat menu
  comments get a reminder, not a second ticket. Comment join is
  deduplicated (one customer per viewer).
- **Helper cap** — the 4th `help` keeps their seat; slots are 3.
- **Locked menu items** — ordering one explains how to unlock it.
- **Empty room** — three AI regulars (Mabel, Theo, June, marked 🤖)
  sit, order and re-order so the café never looks empty; auto mode
  keeps serving and the cats keep roaming. AI regulars never appear
  on the Top Regulars leaderboard.
- **Tie** — two orders finishing together serve in placement order
  (priority gift orders jump the queue, cooking order always first).
- **Disconnect** — cooking, patience timers and cat roaming freeze;
  state is saved every 30s and on events, restored on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: help/pet
keywords, the full menu (keywords, prices, starting unlocks), cat
names/icons/spots, auto vs manual cooking (`autoCook`), cook time,
helper speedup and cap, patience timer, rating penalties, likes per
purr, cozy tuning, growth-stage thresholds and table counts, large
gift growth, customer cap, AI regulars. The **Cook next order**
button / **C** key also works in auto mode to start the next order
immediately when the counter is idle.

## How to test

```bash
bash tests/run-all.sh 058-popup-cafe
```

Or open `http://127.0.0.1:8901/games/058-popup-cafe/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/058-popup-cafe.json`)

Covers: join, comment seating a customer, `latte`/`cake`/`matcha`
orders on the ticket rail, `help` putting on an apron (faster
serving), likes making cats purr, small gift (priority order), medium
gift (cat treat + Bubble Tea unlock), large gift (upgrade progress +
cat trick), share bringing in an AI guest, follow (cat on lap),
`pet Miso`, ordering the newly unlocked `bubble tea`, another order,
more likes. With the test-friendly growth thresholds the café grows
from Kiosk to Small Café inside the harness window.

## Judgment calls

- **Growth thresholds are test-friendly** (4 / 10 / 20 growth points)
  so the harness sees a stage unlock; the prompt's suggested
  real-stream values are 25 / 75 / 150 / 300 orders served — set
  those in `growthStages` for a live stream. Growth points count
  orders served plus large-gift upgrade progress, per the prompt's
  gift mapping.
- **Join/order keywords**: the prompt's suggested defaults — any
  comment seats the viewer, commenting an item name orders it,
  `help` for an apron, `pet <cat name>` to pet.
- **Gift mapping** follows the prompt's suggested defaults exactly
  (small = priority order, medium = cat treat + menu unlock,
  large = upgrade progress + cat trick).
- **Cook time** (not stated on the source page) defaults to 3.2s per
  order in auto mode so the rail visibly moves; helpers cut it 25%
  each as suggested. Patience stays at the suggested 60s.
- **Menu prices / earnings / rating** are flavour state on top of the
  prompt (served orders earn their price; rating 5.0 with the
  suggested brief dip on a missed order).
- **Small-gift order item** is a latte; if the gifter already has an
  order it is bumped to priority instead of stacking a second ticket.
- **Join event** is cosmetic (peeks through the door) per the prompt;
  seating happens on first comment/follow/gift/share.

## Deviation from the prompt

The prompt recommends Unity/Godot for a 3D café with camera drift and
cat-cam close-ups. This build is a **detailed 2D canvas scene**: a cozy
café interior with a sunny window and awning, chalk menu board that
tracks unlocks, shelves of jars and mugs, pendant lamps, a counter with
glass pastry display case, espresso machine with steam and a cooking
progress bar, apron helpers in chef hats (stirring, carrying a tray,
waving — or a bow-tied staff cat when nobody is helping), customers
seated at round tables with order thought-bubbles, served items drawn
on the table and a cat on followers' laps, and four individually
coloured café cats (Miso, Pepper, Mochi, Biscuit) with ears, whiskers,
collars and tail-wag idle animation roaming between perches, purring
hearts and backflip tricks. Growth stages visibly redecorate the room
(kiosk canopy → string lights → bookshelf + cat tree → chandelier +
neon paw). No external assets, works fully offline. Gentle café music
is left to the streamer's own audio; the engine synth covers the
counter bell, serve chime and purrs.
