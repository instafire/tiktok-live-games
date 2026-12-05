# 105 — Dog Chef

A cute dog chef grills an order for every gift and serves it to the
viewer by name — and likes make him wag. Each service is a timed round:
earn 1–3 stars per order for speed, results screen at the timer, then
the next service. No fail state.

## How to play (chat)

| Input | Effect |
|---|---|
| Gift (small) | 🍔 Burger order ticket with the gifter's name + photo |
| Gift (medium) | 🥩 Steak order |
| Gift (large) | 🍱 Feast order with a showpiece serve (flour poof + fanfare) |
| Comment `ORDER` | Free 🥞 pancakes order — one per viewer per service (setting) |
| Comment (other) | Cheer — floating hearts |
| Like | Every 50 likes = happy wag + tail blur; wags fill the happy meter, which speeds cooking |
| Share | 🦴 Treat order for the sharer, once per service |
| Follow | 🦴 Welcome treat served to the follower by name, once per service |
| Join | Prompted to gift to order (cosmetic) |

Orders cook one at a time in gift-arrival order; the rail shows 6
tickets and further orders wait and are added as space frees. Served
within the star window = 3 stars, late = 1 star. The top tipper's photo
rides as the chef's badge; served customers sit at tables with their
dish and stars.

## Judgment calls

- **Queue timeout:** the prompt suggests cancelling orders that wait
  over 60 s. Paid gifts never drop, so the timeout applies only to
  unpaid orders (free/share/follow/bot), which leave grumpy; gift
  orders always serve, late for 1 star.
- **Empty room:** bot customers (Biscuit, Pepper, …) order on a timer
  when the kitchen is idle (`botCustomers` setting to disable).
  Streamer buttons (Serve now / End service / Bot order) pre-empt;
  gifts never trigger the bot fallback.
- Orders still queued when a service ends carry into the next service.

## Settings

All suggested defaults are editable in `SETTINGS` at the top of
`game.js`: service length, menu dishes + cook times per tier, star
window/values, queue cap, cancel window, free/share/follow toggles,
likes-per-wag, happy-meter boost, bot fallback, chaos toggle.
Test-shortened values (7 s service, 1.5–3 s cooks) carry the
real-stream values (5 min service, 20 s cook timer, 60 s cancel) in
comments.

## Deviation

None material: the prompt recommends a web 2D cartoon kitchen, which is
what this is — CSS/emoji art, engine synth audio (ticket ding, service
bell, wag chirps, fanfare), fully offline.

## Test

`bash tests/run-all.sh 105-dog-chef` — the sequence orders by gift
(small/medium/large), free `ORDER`, share and follow treats, wags with
likes, serves dishes, and runs the service timer to the results screen.
