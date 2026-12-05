# Slime Lab — TikTok LIVE Game

A cute slime lab where a cockroach chemist (Gustav, or Rosa) stirs a
big glass bowl, and every gift drops in a new ingredient with a funny
pre-written comment. Each ingredient changes the slime's colour,
texture or behaviour; after 10 ingredients the slime is finished,
named, showcased and saved to the gallery strip, and a fresh bowl
starts. No win or loss — a continuous reaction game.

## How to play (viewers)

- **🎁 Send a gift** — watch what goes in the bowl! There is no join
  queue and no join keyword (the source page names none, so none was
  invented): viewers participate by gifting. The gifter's name and
  profile photo appear on the ingredient callout card.
- **❤️ Likes** — each batch of 10 makes the chemist stir faster and
  the slime wobble for a few seconds.
- **💬 Comment** — the chemist reacts with a short funny line from a
  safe, pre-written bank (rotated; a viewer's comment is never
  repeated verbatim as the joke), 4s per-viewer cooldown.
- **🔁 Share / ➕ Follow** — the chemist waves and adds a confetti
  sprinkle (counts as an ingredient).
- **Join** — a bubble pops in welcome; no ingredient.

## Input → action table

The per-gift mapping is not stated on the source page; the table
below is the suggested default, fully editable in `SETTINGS`
(including each ingredient's comment lines).

| Input | Ingredient | Effect |
|---|---|---|
| Gift small (1–99) | ✨ Rainbow Glitter, 💧 Blue Food Colouring, 🍬 Sugar Sprinkles, 🌿 Mint Extract | Basic ingredient, short comment, colour/texture change |
| Gift medium (100–499) | 🌟 Glow Powder, 🫧 Foam Beads, 🧬 Stretch Serum, 🌌 Galaxy Dust | Special ingredient, bigger reaction, colour change, sparkle chime |
| Gift large (500+) | ☣️ Mystery Goo, 🐉 Dragon Snot, 🌋 Volcano Jelly | Wild ingredient, bubble explosion, fanfare, gifter spotlight callout |
| Share / Follow | 🎉 Confetti Sprinkle | Counts toward the 10; share has a 10s cooldown |
| Like (per 10) | — | Faster stirring + wobble for 4s |
| Comment | — | Chemist line from the pre-written bank |
| Join | — | Welcome bubble pop |

Ingredient effects land within ~0.65s of the gift. The top bar shows
the slime's name, ingredient count (e.g. 6/10), colour swatch and
texture; top gifters rank by coins.

## The loop

Chemist stirs → gift arrives → ingredient drops in with a splash →
slime changes colour/texture → chemist delivers the funny line in
the speech bubble → stirring resumes. At 10 ingredients the slime is
finished: named (e.g. "Professor Wobbles (Ava's slime)", after the
top gifter), shown off with a stretch-and-shine showcase, saved to
the gallery strip (last 8), and a fresh bowl starts. Gifts sent
during the showcase queue and land in the new bowl. If no gifts
arrive for a while, the chemist does an idle gag (tastes the slime,
slips, waves) so the scene stays alive.

## Edge cases

- **Spam** — likes batched, comment reactions cooled down per
  viewer, ingredients queued; if more than 3 are pending they land
  as one "slime is full of surprises" catch-up splash.
- **Empty room** — idle gags plus the constant auto-stir and wobble
  keep the scene alive with zero viewers.
- **Tie** — none apply; ingredients resolve in arrival order.
- **Disconnect** — the scene freezes; bowl, ingredient count,
  ingredients, colour/texture, gallery and finished count are saved
  and restored.
- **Comment safety** — only pre-written lines are ever shown as the
  chemist's joke; viewer names are escaped everywhere.
- **Gift from anyone** — no join needed, so a paid gift always adds
  its ingredient, joined or not.

## Streamer controls

Edit `SETTINGS` at the top of `game.js`: chemist choice
(`'gustav'` / `'rosa'` — Rosa wears a bow), ingredients per finished
slime, showcase length, the full gift→ingredient mapping per tier
with comment line banks, idle-gag interval, like stir-boost
strength, gallery size, voice lines on/off (off by default: text
bubble + engine synth only, fully offline).

## How to test

```bash
bash tests/run-all.sh 071-slime-lab
```

Or open `http://127.0.0.1:8901/games/071-slime-lab/?sim=1` and use
the simulator panel.

## Test sequence (`tests/sequences/071-slime-lab.json`)

Join bubble, a comment reaction, small / medium / large gifts, a
like stir-boost, share and follow sprinkles, more gifts of each
tier and a second comment — 10 ingredients total, so the harness
genuinely reaches the finished-slime showcase and the screenshot
shows the named slime and gallery.

## Judgment calls

- **No join keyword** — the prompt explicitly says not to invent
  one for this gift-driven game; the on-screen instruction is
  "Send a gift — watch what goes in the bowl!".
- **Gift mapping / 10-ingredient finish** are the suggested
  defaults, all editable settings.
- **Sprinkles count** toward the 10 ingredients (they are added to
  the bowl like any ingredient).
- **Test scale**: the idle gag is 14s (real stream: 60s suggested)
  and the ingredient drop 0.65s (real: 1s) so the harness reaches
  the showcase; real values are in the settings comments.
- **Chemist names** (Gustav / Rosa) come from the catalogue
  description; the detail page could not be fetched, so the line
  bank is original and gentle — no insulting any viewer.

## Deviation from the prompt

The prompt suggests a canvas/2D bowl-and-character scene; this build
is exactly that (graphics redo): a layered canvas lab — tiled wall,
ingredient shelves, chalkboard, arched night window, hanging lamp,
bench with burner and test-tube rack — with a detailed cockroach
chemist (glasses, lab coat, bow tie, name badge, six legs, stirring
spoon, talk/wave/wow/taste/cheer expressions) and a living slime
(face, blush, inner bubbles, texture sparkles, wobble/splash squash)
in a glass bowl. Ingredient drops, splash/confetti/heart/bubble
particles, a speech bubble, progress test-tubes and a pedestal
showcase are all canvas-drawn; HUD, callout, gallery, leaderboard
and feed stay DOM. No external assets, fully offline. Voice lines are a setting (off) rather than
shipped audio; the engine synth plays pops, chimes and fanfares.
