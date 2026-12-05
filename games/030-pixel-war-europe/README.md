# Pixel War Europe — TikTok LIVE Game

A glowing pixel map of Europe at night: viewers write their country
and keep its lights on until morning. Countries drain slowly through
the night and are topped up by their viewers' comments, likes, gifts
and follows. At dawn, the countries still lit share the win.

## How to play (viewers)

- **Comment with a country name** — joins you to that country's team
  and adds light (+8). Writing a different country switches teams.
  Country names, common variants, flag emojis and accented names all
  match: "France", "España", "🇩🇪", "UK", "Deutschland". Your team
  shows on your name tag in the feed, and the top contributor per
  country is shown on that country's leaderboard row.
- **🎁 Gift** — large light boost to the gifter's country, scaled by
  gift value (small ≈ +4, medium ≈ +12, large up to +40). A **large**
  gift also lights each neighbouring country (+10).
- **❤️ Likes** — small light trickle to the liker's country
  (requires the liker to have picked a country first).
- **Follow** — one-off light boost (+10) to the follower's country.
- **Comment without a country** — no effect; the game shows a hint
  ("write your country to light it up").
- **Join / Share** — ticker only.

## The loop

Night begins, all Europe glows → each country's lights drain over
time → viewers feed their country with comments/likes/gifts →
countries flicker and go dark as they run dry (dramatic dimming +
sad tone when a country dies) → dawn breaks at the timer end →
surviving countries are named winners with confetti → a new night
starts with all lights restored. Drain is tuned so a country needs
steady but not frantic input to survive.

## Ties and edge cases

- **Multiple survivors share the win** — all countries still lit at
  dawn are named.
- **If all go dark**, the last one out is named as the night's
  winner.
- **Per-user comment cooldown (5s)** plus a **per-country cap on
  light added per second (20)** so one person can't carry a country
  alone.
- **Empty room**: all lights drain slowly and the map dims
  gracefully; the "write your country" prompt stays visible.
- **Disconnect**: drain + timer freeze, resuming on reconnect.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: night length,
light drain rate, comment/like/gift light values, country name
matching list (aliases, flags, common misspellings), number of
countries on the leaderboard, what happens at dawn (winners named,
auto-restart on/off), map colour scheme (per-country colours in the
`countries` list).

## How to test

```bash
bash tests/run-all.sh 030-pixel-war-europe
```

Or open `http://127.0.0.1:8901/games/030-pixel-war-europe/?sim=1`
and use the simulator panel.

## Test sequence (`tests/sequences/030-pixel-war-europe.json`)

Covers: join, "France!" (join + light), "España" (accented match),
"Germany 🇩🇪" (flag match), "Italy" (join), likes (trickle to the
liker's country), small / medium / large gifts (small boost, medium
boost, large boost + neighbours lit), share, "Greece" + follow
(follow boost), and a country-less comment ("hello everyone" — hint,
no effect). Delays are long on purpose: the sequence runs past the
short test night so it triggers a real dawn — unfed countries go
dark first, fed countries survive and are named winners. The harness
asserts game state changes after the sequence (lights, teams,
nights completed, winners).

## Judgment calls (decided for this build)

- **"Morning" is a round timer. Default night length is 15 seconds**
  (`SETTINGS.nightLengthMs: 15000`) — deliberately short so the test
  harness can actually trigger a dawn. For a real live stream, set
  it to `45 * 60 * 1000` (45 minutes, the prompt's suggested
  default). Drain is derived from the night length (an unfed
  country dies after 80% of the night), so the tuning holds at any
  length.
- **Gifts/likes/follows with no team do nothing** except a hint —
  a viewer must write their country first before their gifts or
  likes can feed a country.
- **Winners share the win**; if all go dark, last one out is named.

## Deviation from the prompt

The prompt calls for a real Europe country-boundary dataset
(simplified GeoJSON). No external data is available offline, so the
map is a **stylised schematic Europe drawn on canvas**: simplified
country blobs (ellipses) in roughly correct relative positions —
UK, Ireland, France, Spain, Portugal, Germany, Italy, Poland,
Scandinavia, the Balkans, Greece, Ukraine, Turkey and neighbours —
each in a distinct neon colour with a label and live light %. It
stays legible at phone size; borders are implied by the gaps
between blobs rather than drawn boundary lines.
