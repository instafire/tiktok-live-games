# 109 Sky Squeegee

Clean the dirty glass facade of an office tower — or sabotage it. The
big counter shows dirt left; the lit office (desks, people, lamps)
appears behind the glass as the dirt mask clears. Dirt to 0 = facade
clean, celebration, next building loads. No hard loss: sabotage adds
dirt back. Session score = facades cleaned + dirt added today.

## How viewers play
- **First comment** per viewer per facade leaves a named smudge on the
  glass (cap 14, oldest fades). Later comments show in the feed.
- **Gifts clean by tier:** small = 🧽 sponge patch, medium = 💦
  pressure washer blast, large = 🌧️ rain over the whole facade.
- **Sabotage steer:** comment `MUD`, `PIGEON`, `SAND` or `GUM` before
  gifting and that gift sabotages instead — pigeon splat / mud ball /
  sand storm re-dirty the glass, gum sticks the blade (25% clean rate,
  capped, never stacks past 10 s). `HELP`/`SPONGE`/`WASH`/`RAIN`
  steer back to a specific help item. The steer is spent on one gift.
- **Likes:** every 100 = light rinse patch. **Share:** brief rain
  rinse. **Follow/join:** sparkle with your name on the glass.
- **Streamer:** drag the squeegee (mouse/touch), arrow keys, `R` rain,
  `N` new facade. The auto-squeegee fallback sweeps unattended and
  streamer input pre-empts it for 5 s; gifts never trigger it.

## Judgment calls / defaults
- **Opposite-job tiers:** help and sabotage items share the same value
  tiers in the prompt. Default `giftMode: 'keyword'` — unsteered gifts
  help, a steer comment flips the next gift to sabotage (viewer agency,
  paid gift never wasted). Flip `giftMode` to `'alternate'`, `'help'`
  or `'sabotage'` in SETTINGS to change the default entirely.
- Sabotage is paced by a per-second re-dirty budget; excess waits in
  the FIFO queue and still lands (paid gifts never drop, including
  gifts sent during the celebration — they apply to the new facade).
- No fail state (prompt default); optional `facadeTimerMs` adds a
  shift-over ending. Counter shows units; `dirtDisplay: 'percent'`
  flips it. Test-shortened: ceremony 3.2 s (real 15 s). Seeded dirt
  patterns (`rngSeed`, flippable to random) for a deterministic test.
- State (facades, dirt added, boards, the dirty glass itself) persists
  30 min across disconnects/reloads.

## Deviation
Prompt asks for a realistic 3D facade with a fluid dirt mask. This is
a canvas stand-in: 12×16 dirt-mask grid over a drawn lit office,
emoji/CSS art, engine synth audio only, fully offline.

## Test
`bash tests/run-all.sh 109-sky-squeegee` — sequence smudges, steers a
pigeon and a gum sabotage, washer/share/like-rinse help, then three
rain gifts clean the facade into the celebration and the next facade
loads with queued gifts applied.
