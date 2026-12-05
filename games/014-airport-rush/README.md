# Airport Rush — TikTok LIVE Game

Every comment becomes a traveller with the viewer's photo who queues, clears
security, boards the plane, and flies to the city the chat votes for. Likes
fill the fuel tank; gifts buy fast track, fuel, first class, the captain's
seat — and a private jet.

## How to play (viewers)

- **💬 Comment** — you become a traveller in the queue (one per viewer per
  flight; later comments show as chat bubbles, not duplicate travellers).
  Comment a **city name** (e.g. `Tokyo`, `Paris`, `Bali`) to vote for the
  destination — one vote per viewer per flight, changeable; the leading city
  at take-off wins, ties go to the earliest vote.
- **❤️ Like** — fills the fuel tank (2 fuel per like, editable).
- **🎁 Gift, small tier (1–99 coins)** — fast track / priority boarding: you
  jump to the front of the queue (the two are the same action, merged — see
  below).
- **🎁 Gift, medium tier (100–499)** — fuel truck AND first-class seat, both
  fire: +300 fuel and a first-class seat with a gold window frame.
- **🎁 Gift, large tier (500+)** — captain's seat: your photo appears in the
  cockpit for the flight. A gift of **2,000+ coins** instead launches your
  own **private jet** that takes off alongside the plane.
- **Follow** — you join the queue with a "new flyer" badge. **Share** — a
  paper-plane animation. **Join** — welcome only.

## Flight cycle

Repeating cycles: queue → security → board → vote → fuel → take-off → land
→ postcard of every passenger → new vote. The plane takes off when the fuel
tank is full **and** at least one passenger has boarded; if the tank fills
with zero passengers it waits. If the plane is not full when the tank fills,
it takes off with whoever boarded. Travellers who did not board stay in the
queue for the next flight. Fuel-truck fuel and likes arriving mid-flight go
to the **next** flight's tank. Frequent-flyer ranks accumulate across
flights: 1 flight Bronze, 3 Silver, 5 Gold, 10 Platinum, 20 Diamond.

## Queue, votes, ties

- Visible queue caps at 40; the rest wait in a "standby" count.
- Destination vote leaderboard shows the top 3 of the 30 cities. No votes
  at take-off → the default destination (Tokyo) wins.
- Disconnect freezes boarding; the flight resumes on reconnect. Ranks and
  the flight number persist 5 minutes across reloads.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: the 30-city destination
list, likes → fuel value, fuel needed per flight, gift-tier mapping,
private-jet coin threshold, queue cap, traveller-per-viewer rule, rank
thresholds, vote-change rule, flight / postcard durations, mute
(`TikLive.audio.setMuted(true)` from the `?sim=1` panel).

## How to test

```bash
bash tests/run-all.sh 014-airport-rush
```

Or open `http://127.0.0.1:8901/games/014-airport-rush/?sim=1` and use the
simulator panel.

**Win path:** `?fuel=N` overrides the fuel needed per flight at boot.
Verify manually: open `.../games/014-airport-rush/?fuel=20&sim=1`, run the
demo sequence — the tank fills from the 60 likes, travellers board, the
plane takes off for Tokyo (leading vote), lands, and the postcard shows
every passenger plus Zoe's private jet.

## Test sequence (`tests/sequences/014-airport-rush.json`)

Covers: join, comment-to-traveller + city vote (Tokyo, Paris, Bali), likes
(fuel), small gift (fast track to front of queue), medium gift (fuel truck +
first class, both), large gift (captain's seat), 2,500-coin gift (private
jet), share (paper plane), follow (new-flyer badge), a vote change
(Paris → Tokyo is covered by Omar's Paris vote vs the Tokyo lead), and a
repeat comment (chat bubble, no duplicate traveller). The harness asserts
game state changes after the sequence.

## Notes / deviations

- The prompt lists fast-track boarding and priority boarding as separate
  gift mechanics, both on the low tier. They are the same action (sender
  jumps to the front of the queue), so they are merged into one low-tier
  effect — documented here and in `game.js`.
- The prompt lists the fuel truck and the first-class seat as separate
  medium-tier mechanics. One gift tier cannot carry two separate gifts, so
  a medium gift fires **both** (fuel + first-class seat).
- A 2,000+ coin gift launches a private jet **instead of** the captain's
  seat: the sender flies their own jet alongside the plane and is removed
  from the main-plane queue; they still appear on the landing postcard as
  a private-jet passenger.
- Empty room: the plane waits with a "comment to board!" prompt — no
  take-off with zero passengers.
- All settings are editable in the `SETTINGS` object at the top of `game.js`.
