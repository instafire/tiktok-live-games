# Real-connector hook

Games in this repo never talk to TikTok directly. They only talk to the shared
engine's event bus (`TikLive.on(...)` / `TikLive.emit(...)`). A real TikTok LIVE
connector is a separate, small adapter that translates live-room events into
engine events and calls `TikLive.emit(event)`. It plugs in at exactly one place.

## Event shape (the only contract)

Every event passed to `TikLive.emit` looks like this:

```js
{
  type: 'comment' | 'like' | 'gift' | 'share' | 'follow' | 'join',
  viewer: { name: 'Ava', photoUrl: 'https://...' },  // photoUrl may be ''
  text: 'A',        // comment text (comments only)
  coins: 199,       // gift coin value (gifts only) — engine maps to a tier
  count: 50,        // like count in this burst (likes only)
  at: 1770000000000 // ms timestamp; defaults to Date.now()
}
```

Gift tiers (engine default, editable in `engine/tiklive.js` via
`TikLive.setTierThresholds`): small 1–99 coins, medium 100–499, large 500+.

## How to plug a connector in

1. Pick a maintained TikTok LIVE connector library for your language
   (for example a Node `tiktok-live-connector` package, or the equivalent
   Python library feeding a local WebSocket). The connector must handle
   reconnects and de-duplicate events — the engine keeps a 500-event log
   but does not de-duplicate for you.
2. Write a tiny adapter (example: `connector/adapter.js`) that subscribes to
   the live room and, for each live event, calls `TikLive.emit(...)` with
   the shape above. Load it in the game's `index.html` **after**
   `engine/tiklive.js` and **before** `game.js`, or run it as a separate
   page that posts events to the game page. Either way, games never import
   the adapter and never know it exists.
3. In OBS, use the game page as a browser source as usual. The adapter
   runs on the same PC, in the same browser context or a sidecar process.
4. To go back to simulated events, just don't load the adapter — the
   simulator (`window.__tiklive.inject`, `?sim=1` dev panel) works the
   same way the adapter does, through the same `emit` call.

## What the adapter must NOT do

- Never call game code directly, never touch `window.__tiklive.state`,
  never write to `localStorage` keys owned by a game.
- Never forward raw TikTok payloads; translate them to the event shape
  above first (this keeps games backend-free and testable offline).
- Never send credentials, session cookies, or tokens anywhere. The
  connector's login lives in the connector's own config, never in a game.

## Offline mode (default)

With no adapter loaded, every game runs on simulated events only
(`?sim=1` dev panel, `window.__tiklive.inject`, scripted sequences in
`tests/sequences/`). All tests run in this mode.
