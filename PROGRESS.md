# Progress — 120 TikTok LIVE games

Status: `not started` | `built` | `tested-pass` (harness PASS + screenshot).

## Individual game rework

This section tracks the sequential gameplay and visual review, separately from
the original smoke-test status below.

| # | Game | Changes | Browser checks |
|---|------|---------|----------------|
| 001 | Team Clash | Round damage meter, distinct strike effects, likes attributed per viewer, gift attacks held during pause | Scripted events, paused timer, opposing like batches, same-tier gift queue |
| 002 | Vault Vacuum | Bills travel to the actual intake, machine finishes change by tier, purchase meter, cash overflow across multiple piles | Scripted events, manual buy, multi-pile rollover |
| 003 | Phone Flip Parkour | Repeatable courses, actual gap geometry drives the phone’s arc and tilt, vote countdown, top liker credited on the phone | Scripted events, top-liker attribution, midpoint jump geometry |
| 004 | Ball Vacuum | Balls fly into the active intake, lit suction rings, padded pit walls, finish waits for the last ball’s animation | Scripted events including second hose and clog |
| 005 | Hill Rush | Boost gifts arm jumps for visible rocks, distance-driven wheels, terrain layers and impact response | Scripted events and a queued jump clearing a rock |
| 006 | Live Printer | Printer-specific numbered paper feeds, featured posters held on screen, like slips correctly credited | Scripted milestone run, 500-like tally, featured poster during ongoing printing |
| 007 | Gold Magnet | Coins visibly fly to the moving magnet poles, crane and lightning animation, capped sabotage credit | Scripted events, one lightning strike followed by one jail |
| 008 | Flag Wars | Geographically arranged territory tiles, connected routes, capture animation, likes credited to the right country | Scripted events, two countries credited independently |
| 009 | Wild Grass Trimmer | Continuous cut swaths, tapered grass, visible regrowth, named machines on separate passes | Scripted events including regrowth, mower and tractor |
| 010 | Animal Run | Track markings and finish strips, per-lane ranking, sprint and hop animations, idle exhibition | Scripted events including likes, gifts and country adoption |
| 011 | Robot Cleaner | Dirt spots shrink, cleaning leaves a wet trail, working brushes and jam lights, incoming trash delays the clear | Scripted events including all three medium gift effects |
| 012 | Ocean Pump | Receding foam and exposed sand, Kraken surfaced and driven off with visible animation, jailed hand pump stops moving | Scripted events including Kraken, gift pumps and the jail cage |
| 013 | Quiet Run | Perspective tunnel, distinct crates and shutters, timed dodge and collision cues, keyboard focus and reduced motion | Scripted events with simulated mic |
| 014 | Airport Rush | Runway, climb and approach animation, route progress, next-flight votes and upgrades kept through landing | Scripted events and flight handoff |
| 015 | Diamond Cave | Faceted cave walls, moving nozzle and canister feed, manual shop availability, overlapping power cuts pause equipment correctly | Scripted events and checkout availability |
| 016 | Present Pile | Lit workshop, layered forest and sleigh, wrapped parcels fly into the cargo rail, the visible pile refills from the real count | Scripted events and crane/help gifts |
| 017 | Deep Sea Monster Fishing | Animated tentacles, visible line strain, per-viewer reel contributions, catch checked before the monster sinks | Scripted events and independent like credit |
| 018 | Dance Stage | Distinct costume finishes, new dance moves, active spotlight and routine countdown with next dancer credit | Scripted solo, group and special queues |
| 019 | Rooftop Evac | Floor tracker, city silhouette, persistent zombie nodes, responsive health and vote bars, walking and impact cues | Scripted upgrades and zombie waves |
| 020 | Message in a Bottle | Animated paper reveal, accessible bottle controls, merged messages retained, FIFO gold priority and cumulative likes | Scripted moderation and targeted queue order |

| # | Game | Status |
|---|------|--------|
| 1 | Team Clash | tested-pass |
| 2 | Vault Vacuum | tested-pass |
| 3 | Phone Flip Parkour | tested-pass |
| 4 | Ball Vacuum | tested-pass |
| 5 | Hill Rush | tested-pass |
| 6 | Live Printer | tested-pass |
| 7 | Gold Magnet | tested-pass |
| 8 | Flag Wars | tested-pass |
| 9 | Wild Grass Trimmer | tested-pass |
| 10 | Animal Run | tested-pass |
| 11 | Robot Cleaner | tested-pass |
| 12 | Ocean Pump | tested-pass |
| 13 | Quiet Run | tested-pass |
| 14 | Airport Rush | tested-pass |
| 15 | Diamond Cave | tested-pass |
| 16 | Present Pile | tested-pass |
| 17 | Deep Sea Monster Fishing | tested-pass |
| 18 | Dance Stage | tested-pass |
| 19 | Rooftop Evac | tested-pass |
| 20 | Message in a Bottle | tested-pass |
| 21 | Butter Slide | tested-pass |
| 22 | Pop Clinic | tested-pass |
| 23 | Paint Me! | tested-pass |
| 24 | Cliff Hauler | tested-pass |
| 25 | Big Top Climb | tested-pass |
| 26 | Santa's House | tested-pass |
| 27 | Christmas Snow Rush | tested-pass |
| 28 | Car Wash | tested-pass |
| 29 | Sky Rope | tested-pass |
| 30 | Pixel War Europe | tested-pass |
| 31 | Stadium Chant | tested-pass |
| 32 | Sunbreak Bay | tested-pass |
| 33 | Counter Rush | tested-pass |
| 34 | Ludo War | tested-pass |
| 35 | Block Jury | tested-pass |
| 36 | Loy Krathong | tested-pass |
| 37 | Error Storm | tested-pass |
| 38 | Missile War | tested-pass |
| 39 | City Tram | tested-pass |
| 40 | Love Stage | tested-pass |
| 41 | Hill Clash | tested-pass |
| 42 | Balloon Battle | tested-pass |
| 43 | Word Galaxy | tested-pass |
| 44 | Brick Box | tested-pass |
| 45 | Chest Cove | tested-pass |
| 46 | Midnight Manor | tested-pass |
| 47 | Great Sieges | tested-pass |
| 48 | Sky Hop Saga | tested-pass |
| 49 | Ramwong Fair | tested-pass |
| 50 | Crown Kingdom | tested-pass |
| 51 | Escort Caravan | tested-pass |
| 52 | Frontline | tested-pass |
| 53 | Noche Latina | tested-pass |
| 54 | Paint Wall | tested-pass |
| 55 | Wedding Convoy | tested-pass |
| 56 | Last Farewell | tested-pass |
| 57 | Live Concert | tested-pass |
| 58 | PopUp Café | tested-pass |
| 59 | Sıra Gecesi | tested-pass |
| 60 | Pagoda Builders | tested-pass |
| 61 | Country Rumble | tested-pass |
| 62 | Flag Stampede | tested-pass |
| 63 | Doomsday Express | tested-pass |
| 64 | Bead Charms | tested-pass |
| 65 | Snake Duel | tested-pass |
| 66 | Horon | tested-pass |
| 67 | Spray Wall | tested-pass |
| 68 | Dish Pan-ic! | tested-pass |
| 69 | Dune Derby | tested-pass |
| 70 | Fishing Pond | tested-pass |
| 71 | Slime Lab | tested-pass |
| 72 | Border Control | tested-pass |
| 73 | Toxic Water | tested-pass |
| 74 | Slow Radio | tested-pass |
| 75 | Micro Manager | tested-pass |
| 76 | Temple Blessing | tested-pass |
| 77 | Mars Legion | tested-pass |
| 78 | Zombie Lawn | tested-pass |
| 79 | Throne Thief | tested-pass |
| 80 | Stick Brawl | tested-pass |
| 81 | Moon Sweep | tested-pass |
| 82 | Punch Battle | tested-pass |
| 83 | Talking Host | tested-pass |
| 84 | Tower Battle | tested-pass |
| 85 | Melon Burst | tested-pass |
| 86 | Block Disco | tested-pass |
| 87 | Sand Breaker | tested-pass |
| 88 | Viewer Town | tested-pass |
| 89 | World Conquest | tested-pass |
| 90 | Sky Tower | tested-pass |
| 91 | AI Quiz Show | tested-pass |
| 92 | Roof Skater | tested-pass |
| 93 | Helix Duel | tested-pass |
| 94 | Sky Pilot | tested-pass |
| 95 | Wall Breaker | tested-pass |
| 96 | Football Cup | tested-pass |
| 97 | Needle in a Haystack | tested-pass |
| 98 | Push Battle | tested-pass |
| 99 | Penalty | tested-pass |
| 100 | Silent Ward | tested-pass |
| 101 | Grand Prix | tested-pass |
| 102 | Crowd Race | tested-pass |
| 103 | Circle Clash | tested-pass |
| 104 | Dead Run | tested-pass |
| 105 | Dog Chef | tested-pass |
| 106 | Singing Cat | tested-pass |
| 107 | AI Girl | tested-pass |
| 108 | Run For Country | tested-pass |
| 109 | Sky Squeegee | tested-pass |
| 110 | Castle Road | tested-pass |
| 111 | Aquarium | tested-pass |
| 112 | Midnight Delivery | tested-pass |
| 113 | Mystic Tarot | tested-pass |
| 114 | Blade Arena | tested-pass |
| 115 | Territory Plus | tested-pass |
| 116 | Territory War | tested-pass |
| 117 | Egg Smash | tested-pass |
| 118 | Chicken Cross | tested-pass |
| 119 | Mya's Ice Cream Cart | tested-pass |
| 120 | Mya's Driving School | tested-pass |
