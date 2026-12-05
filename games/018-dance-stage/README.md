# Dance Stage — TikTok LIVE Game

A gift-driven dance show: four dancers wait on a neon club stage, and every
gift sends one of them forward to dance for the viewer who sent it. No win
or lose state — a continuous performance. Every 10 minutes a show segment
ends with a finale group dance and the next show begins.

## Deviation from the source prompt (documented)

The source specifies **"real video dancers"** — pre-recorded video of real
performers. This project is offline with no video assets, so that cannot be
built here. Instead the four dancers are **animated stylised CSS figures**
(distinct outfits, colours, skin/hair, and a signature dance-move animation
each). Everything else follows the prompt: one dancer steps forward per
gift, gifter name + photo in the lower-third banner, group dance and twerk
show on big gifts, queued dances, crowd energy from likes, shout-outs from
comments, spotlight flash on follow.

## The dancers

- **Ruby** — pink sequin dress, Bounce
- **Kai** — cyan streetwear, Spin
- **Luna** — purple sparkle jumpsuit, Wave
- **Milo** — amber retro jacket, Shuffle

## How to play (viewers)

- **🎁 Gift (any)** — one dancer steps forward and dances a solo routine
  (8–15s) with your name and photo in the lower-third banner. Dancers rotate
  in order by default (see settings for random / tier-picked rotation).
- **🎁 Gift over 100 coins** — GROUP DANCE: all four dancers together (12s).
- **🎁 Gift 500+ coins** — TWERK SHOW: one dancer takes the stage (10s).
  Toggleable off by the streamer (`twerkEnabled`).
- **❤️ Like** — crowd energy: the stage lights pulse and the energy bar
  rises (batched). Energy slowly drains, so the room has to keep it up.
- **💬 Comment** — shout-out on screen and in the feed; no dancer trigger.
- **Follow** — spotlight flash + your name on the stage screen.
- **Share** — small energy boost. **Join** — welcome only; the gift itself
  is the entry (no join keyword, per the prompt).

## Gift floods

Gifts queue back-to-back so dances never overlap. The queue count is shown
at the top; the visible number caps at 9 (`queueDisplayCap`) while counting
continues past it.

## Streamer controls

Edit the `SETTINGS` object at the top of `game.js`: rotation mode
(`rotate` / `random` / `tier-picked`), solo dance length range, group-dance
and twerk thresholds and lengths, `twerkEnabled` toggle, `showPhotos`
toggle, queue display cap, energy rates, show length. Mute via
`TikLive.audio.setMuted(true)` from the `?sim=1` panel. Disconnect freezes
the show; the queue survives a short reconnect and dances resume in order.

## How to test

```bash
bash tests/run-all.sh 018-dance-stage
```

Or open `http://127.0.0.1:8901/games/018-dance-stage/?sim=1` and use the
simulator panel.

## Test sequence (`tests/sequences/018-dance-stage.json`)

Covers: join, likes (crowd energy), a comment (shout-out), a small gift
(solo dance), a medium gift over 100 coins (group dance), a large gift
(twerk show), two more small gifts (queueing), follow (spotlight flash +
name on screen), share, and a second comment.
