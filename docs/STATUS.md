# Rivers & Crowns: development status

_Last updated 2026-12-15 · Phases 3–5 done, Phase 2 balance and art polish left · [play the current build](https://claude.ai/artifact/FueUfCZq7Kuejc8hN91gi8)_

A HoMM II-style turn-based strategy game set in a fictional river basin inspired by northeastern
North America around 1700. This is a personal project; none of it is meant as real history.

## At a glance

| | |
|---|---|
| Playable | Four factions (New France, Haudenosaunee, English Colony, Wabanaki), any pairing; two maps (the River Basin and the Lake Crossing) and four scenarios, vs AI or hotseat; a three-chapter campaign for any faction |
| Code | ~7,200 lines of TypeScript in `src/` (Vite, PixiJS v8, plain HTML/CSS UI) |
| Tests | 261 passing (Vitest), plus gated reports (`BALANCE=1`, `CAMPAIGN=1`, `CHAPTERS=1`, `UNITS=1`, `POWER=1`, `SIEGE=1`, `COMMANDS=1`) |
| Units | 33: 7 per faction + 5 neutral guards |
| Heroes | 12 (3 per faction), each with a portrait and a map figure; the three riders gallop and the nine parties on foot walk, in eight directions |
| Install | A production build is an installable web app that plays offline (`src/pwa.ts`, `pwa/`); see the README. The artifact link plays online only. |
| Art | Made on the Mac Studio (local models, no per-image cost; [art-pipeline.md](art-pipeline.md)). The old OpenRouter scripts are kept as legacy ($2.78 of credit left). |

## What the game has now

### Battles (`src/sim/battle.ts`, `src/render/battleView.ts`)
- 11×7 hex field with woods (cover, half damage), rocks and field works.
- Fire and reload: muskets must reload after shooting; bows never do. Skirmishers can move and fire.
- Melee with strike-backs, charge bonuses, morale, units that steady or inspire their neighbours.
- Hero Command abilities (one per round): every hero knows Rally, Coordinated Volley and Fieldworks, and each faction
  has one of its own (2026-12-15; `command` in `factions.json`, rules in `ABILITIES`):
  - New France, **Press On** (2): a unit that has already acted acts again this round, reloaded if no enemy is next to it.
  - Haudenosaunee, **Sudden Rush** (1): no one strikes back at your melee units for the rest of the round.
  - English Colony, **Make Ready** (2): every unloaded unit with no enemy next to it reloads at once.
  - Wabanaki, **Slip Away** (1): the unit to move, if an enemy is next to it, moves up to 3 hexes and still takes its turn.
- **Finish battle** (2026-12-15): two clicks hand the rest of a battle to the AI, for both sides at once, at any point
  (also while it is moving, and when watching AI vs AI). Before a fight against the AI the map shows both armies and
  offers to leave it to your officers: the AI fights it out unseen, and you accept the result or fight it yourself from
  the start with the same dice. Hotseat battles between two people skip that card.
- Hero skills feed in: Leadership (morale), Marksmanship (ranged), Tactics (melee).
- Town sieges (`fortify`): the walls run along the attackers' edges of column 8 and block movement both ways.
  Level 1 (palisade) is three walled strongpoints with gaps between; level 2 (rampart or fortified palisade) closes
  the column except for the gate on the middle row. A blow struck over a wall does half damage and the strike-back
  is full; fire at a wall hex does half damage, a third on a level-2 rampart. Enemies across a wall don't pin
  shooters. The garrison mans the walls with its shooters and holds the gate or gaps with its melee. A French town
  with Artillery adds a gun.
- Game and AI-vs-AI campaigns build a battle the same way (`encounterBattle` in `world.ts`), so the campaign
  reports include real sieges.
- A scoring battle AI; AI-vs-AI fights auto-resolve. In a siege it marches for the gate, keeps the gate held and
  doesn't sally out past the wall without good reason. In a long stand-off melee troops stop waiting under cover and
  close in.
- Every fight on the map has its own ground (2026-12-15, `src/sim/fields.ts`): woods and rocks from the seed, the same
  on both sides column for column. Fights on a ford or portage are fought at the river: deep water no one crosses,
  and shallows that take 2 movement a hex, where every hit on a unit does a quarter more damage. In winter the
  river is frozen right across.
- HoMM-style cursors: boot (move), crosshair or arrow (fire, with a "½" badge for half damage),
  a sword pointing the way the blow lands, flag (Rally), spade (Fieldworks).

### Adventure map (`src/sim/world.ts`, `src/render/mapView.ts`, `src/ui/mapScreen.ts`)
- Two painted maps: the River Basin (40×26 tiles; the ford and the portage are the only river crossings) and the
  Lake Crossing (48×32; round the lake by the north ford or the south portage, over the sandbars to the island, or
  by boat). Four scenarios (`src/data/scenarios.json`) with a picker on the title screen.
- Tree crowns are their own layer (2026-12-08): each map is a ground painting with the trees taken off plus the
  crowns in half-tile pieces (`src/data/canopy.json`, `tools/map_canopy.py`), drawn row by row with the objects and
  heroes, so a hero passes behind a tall tree and in front of the one below. Crowns fade smoothly (a shader,
  `src/render/canopyMesh.ts`) over heroes and anything you can click.
- The Three Crossings campaign (`src/sim/campaign.ts`, `src/data/campaign.json`): pick a faction and play three
  chapters (the basin, the lake, the Village Treaty) against the other three factions in turn. The best hero carries
  their level, skills and half of each stack into the next chapter; a lost chapter can be tried again.
- Scrolling, zooming camera; minimap; fog of war; town labels.
- Mounted heroes gallop and heroes on foot walk with their party (2026-12-15): five drawn views mirrored to eight directions, six frames a stride tied to the
  ground covered, so feet and hooves don't slide; the hero turns with the path and stays facing the way it stopped
  (`src/render/ride.ts`, sheets from `tools/ride_pack.py`). On foot every
  person was drawn alone and put together by `tools/foot_pack.py`, so everybody's legs move, out of step, and the one
  nearer to us is in front in every view. The Clan Mother walks with the Captain's two men.
- Up to 3 heroes per side: hire in a town (1,500 coin), select from the sidebar or map, swap
  troops between adjacent heroes. Defeated heroes return to the hire pool.
- Experience and levels: each level offers a choice of two skills from eight, three levels each
  (Pathfinding, Logistics, Scouting, Leadership, Marksmanship, Tactics, Diplomacy, Surgery).
- Mines with daily income, pickups, a lookout tower, neutral guards with zones of control.
- Independent communities (`src/data/communities.json`), each with its own agreements:
  - Riverside Village: alliance (weekly warriors), guides (forest at grass cost for the week), weekly trade.
  - Fishing villages (Weir Point and Heron Cove on the lake): alliance, boatmen (free boats and faster water travel
    for the week), trade.
  - Fur Traders' Post (on the basin): a fur contract (600 coin now, 150 a day for 7 days), scouts (reveal the land
    within 16 tiles), trade in iron and timber.
- Boats (Lake Crossing): any hero hires a boat at a landing (French bateau, Haudenosaunee elm-bark canoe, English
  whaleboat, Wabanaki birchbark canoe; each faction's fee, boarding cost and water speed are in `factions.json`).
  Going ashore, or reaching an object or a hero from the water, ends the day. Wabanaki canoes are cheaper, faster
  and carried over portages.
- Landing watch (Lake Crossing): each town keeps a watch at its own landing (`watch` on the landing in the map
  file). Whoever holds the town sees every boat out on the lake, through the fog; the boat is drawn above the fog
  and has a tooltip.
- A hero standing at its own town's gate stands with the town: attacking it means storming the town, and the
  garrison fights behind the walls. The tooltip on such a hero says so.
- Two victories: capture the enemy town, or hold the ford blockhouse, portage camp and Island
  Trading Post at the start of 4 of your turns in a row. Elimination also ends the game.
- Cursor and target ring show what a click does (move, enter, attack, claim, pick up, talk,
  visit, exchange); the tooltip starts with the same action for touch screens, and says why a tile can't be
  reached (deep water, rock, guards in the way, your own hero blocking).
- Finds (2026-12-15, `src/sim/finds.ts`): 16 pieces of hero equipment (`src/data/equipment.json`), a few on each map,
  drawn for each game from its seed. What a hero carries adds up (stats, movement, sight, morale, damage, surgery,
  discounts) and shows in the side panel. Heroes side by side can hand it over in the Exchange window. A beaten
  hero's equipment goes to the winner; guards who beat a hero keep it until someone clears them. A campaign hero
  brings theirs into the next chapter.
- Places with a choice (`src/data/events.json`): a burned trading house, an old battlefield, a cairn, a cabin, a
  beached canoe, a wayside shelter. Each game draws an event for each place (12 in all, two choices each, with what
  they cost and give on the button). The first choice settles a place; walking on leaves it for later. The AI uses
  equipment and places too.
- Fresh layout (title screen, `src/sim/shuffle.ts`): mines, finds, wild guards and places are laid out afresh from the
  seed. Each may only move to ground about as far from both towns as its drawn place (within 5.5 tiles of open
  ground), finds trade contents only on their own side, wild guards change kind but keep their strength, and whatever
  could be reached without a fight still can. Towns, villages, crossings and river posts stay put.
- Seasons: winter comes on day 15 (or never: "Autumn only" on the title screen). The fords freeze and cost no more
  than open ground, boats stop at the ice, every march is a tenth shorter (not with snowshoes), fields yield half
  (fishing camps don't), and fur contracts pay half as much again. Both maps and all seven battlefields have a
  painted winter version; snow on the sprites is worked out from the autumn art (`src/render/snow.ts`).
- The side panel and the log always show the player's own side, also while the AI moves; the rival's building,
  recruiting and finds stay out of the log.
- Keys: H (or Tab) next hero, T town, Space march the planned route, E end turn, Esc close; arrows/WASD scroll.
- A morning report at the start of each human turn: overnight income, a new week's recruits, posts and mines
  lost, heroes beaten, and the enemy heroes in sight (with a Show button).
- A first-day coach for a new one-player campaign (move, claim a mine, recruit, build, end the day), shown once
  per browser, with Show me buttons and Skip.
- Autosave at the start of each human turn, behind Continue on the title screen. Three named slots (2026-12-15) under
  Save / load on the map and Saved games on the title screen (`src/ui/saves.ts`, `savesDialog.ts`). A slot can be
  exported as a piece of text (about 4 KB on day 1) or a file and imported in another browser, so a game can move
  between the artifact and the installed app; a campaign chapter takes its campaign along. Imports are checked: a save
  with unknown units, factions or finds, or with markup in its text, is refused.

### Towns
- Ten buildings per faction, drawn onto the town painting as they are built (layered art).
- Dwellings, income, growth, sight, movement and wall buildings; either/or branches.
- Weekly recruits, garrison management, hero hiring tab.

### Factions (`src/data/factions.json`, design in [factions.md](factions.md))
- Every faction is a row of data: name, colour, music, siege walls and battlefield, town and town hero, town gun,
  garrison, growth, AI build order, movement costs, start army and resources. Nothing else in the code names a
  faction. The title card's Custom campaign picks a faction and a controller (human or AI) for each side; when both
  sides play the same faction, flags and the minimap use seat colours.
- **English Colony:** Platoon fire (+25% fire damage when the unit hasn't moved this turn), slow on the march
  (20 a day, forest 30), and the richest trade buildings (Harbour +200 coin, Market +300).
- **Wabanaki:** canoe country (fords and portages cost the same as open ground), seasonal camps (+10% town growth
  for each mine or route post held, up to +50%, on top of a lower base growth), light and quick troops.
- Missing art falls back safely: a unit without sprites borrows a same-tier unit, a hero without a portrait or map
  figure borrows one, a faction without music plays the existing tracks.

### AI (`src/sim/mapAi.ts`, `src/sim/ai.ts`)
- One shared turn loop for every AI player. Moves every hero, strongest first; builds from a set order; recruits;
  hires up to three heroes; picks skills; uses the village.
- Keeps a home garrison and runs home when it sees a threat; guards and retakes the river-route posts and plays for
  the routes win when the enemy town is too strong; a friendly hero on a one-tile crossing steps aside.
- Sense of danger (2026-12-08): a hero afloat counts as a threat at its boat's speed, not walking speed; a target
  is judged by where the hero stops for the night on the way, not only where it ends up (it won't walk out of
  safety into a stronger army's reach); a hero at home stays behind the walls while an army that would beat it is
  within a day; the main army races home when an army that would take the town will get there first, even one it
  could beat in the field (chasing a quicker army only leaves the town open).
- Judges fights with `armyPower`: a per-figure strength from health, damage, attack and defence, times what the
  unit's traits and speed are worth, fitted on 1,400 simulated battles. It predicts 98% of outcomes on fresh battles
  with no lean between the factions (bias 0.002).
- Difficulty per AI rival, picked on the title card: **Easy** starts short of materials, wants a bigger edge and
  keeps more at home; **Hard** starts with extra coin, iron and provisions, fights at a slimmer edge and travels
  light. The rules are the same for every level.
- Battle AI values targets by fighting strength, weighs the danger at the hex it ends on, and uses Rally, Volley and
  Fieldworks.

### Audio
- Twelve Lyria 3 music tracks with a crossfading player (title, map and town for each of the four factions,
  battle, victory, defeat).
- Recorded sound effects in `public/assets/sfx/` (credits in `CREDITS.md` there and on the title
  screen): Oculus Audio Pack 01 (CC BY 4.0), Kenney packs (CC0), Musket Mod shots (MIT/CC0).
  Synthesized fallbacks in `src/audio/sfx.ts`; hoofbeats are still synthesized.

## Content

| Side | Units |
|---|---|
| New France | Habitant Militia, Voyageurs, Troupes de la Marine, Colour Party, Field Gun, **Grenadiers**, **Mounted Militia** |
| Haudenosaunee | Scouts, Bowmen, Musket Warriors, Club Warriors, War Captain's Band, **Sharpshooters**, **Slat-Armour Guards** |
| English Colony | Provincial Militia, Rangers, Redcoat Regulars, Pioneers, Provincial Troopers, Marines, Royal Artillery |
| Wabanaki | River Hunters, Harpooners, Canoe Raiders, Coast Watchers, Musket Hunters, War Party, Sagamore's Band |
| Neutral | Wolves, Black Bear, Deserters, **Catamount**, **River Brigands** |

Heroes: Élise Marchand (Leadership), Antoine Lefèvre (Logistics), Jean-Baptiste Roy
(Pathfinding); War Captain (Tactics), Clan Mother (Diplomacy), Pathfinder (Scouting); Edward Hartwell, Samuel
Pemberton, Josiah Whitcomb (English, all fictional); Sagamore, River Guide, Trader (Wabanaki).

## Latest test results (2026-12-15)

- With finds, varied battlefields, winter and the larger English start army (20 campaigns per ordered pairing on the
  basin, 12 on the lake, Normal; about ±5 points a row on the basin):

  | | Basin, as drawn | Basin, fresh layouts | Lake | Basin before all this |
  |---|---|---|---|---|
  | Wabanaki | 58% | 52% | 86% | 61% |
  | French | 59% | 51% | 19% | 42% |
  | Haudenosaunee | 43% | 46% | 43% | 52% |
  | English | 39% | 51% | 51% | 45% |
  | West seat | 52% | 45% | 48% | 45% |

  One feature off at a time: winter, fresh layouts and the new battlefields each move little; the finds (equipment or
  places, either alone) lift the French against the English from 40% to about 70%. Without any change the English
  fell to 28%, so their start army grew (Militia 17 to 22, Rangers 10 to 11, Regulars 7 to 8). A quicker English march
  (22 instead of 20) evened things out about as well, but the slow march is part of who they are.
- 240 AI battles on each kind of field: median 7–9 rounds, the longest 41, no draws. The river adds about a round.
- 261 unit tests pass (11 gated reports skipped). New: finds, places, fresh layouts and winter (`tests/finds.test.ts`),
  battlefields (`tests/fields.test.ts`), snow and winter paintings (`tests/snow.test.ts`), and the heroes' gallop and walk (`tests/ride.test.ts`). Campaign runs
  take `FRESH=1` (fresh layouts) and `WINTER=0` (autumn only).

Earlier the same day, before the finds:

- River basin with the faction commands (20 campaigns per ordered pairing, 240 in all, Normal), against the same seeds
  with the commands switched off:

  | | With | Without |
  |---|---|---|
  | Wabanaki | 61% | 64% |
  | Haudenosaunee | 52% | 54% |
  | English | 45% | 35% |
  | French | 42% | 47% |
  | West seat | 45% | 48% |

  About ±5 points of noise a row. Make Ready closes most of the English gap; Press On does not lift the French.
- Lake Crossing with the commands (12 campaigns per ordered pairing): Wabanaki 86%, Haudenosaunee 49%, English 39%,
  French 26%; west seat 51%: as before within noise.
- `armyPower` with the commands (`POWER=1`): the stronger army wins 96.6% of the time (98% before), French–Haudenosaunee
  bias 0.013 (0.002 before).
- Equal armies by `armyPower`, with and without each side's own command (`COMMANDS=1`, 24 seeds): Make Ready +15
  points, Press On and Sudden Rush +3, Slip Away +1. The report also shows French armies losing to equal English
  ones 93% of the time: `armyPower` overrates the French there or underrates the English. Look at it in the balance pass.
- 222 unit tests passed then (11 gated reports skipped), including the commands (`tests/commands.test.ts`), saved games
  (`tests/saves.test.ts`), the installable app (`tests/pwa.test.ts`), boats (`tests/boats.test.ts`), the communities
  (`tests/communities.test.ts`), the campaign (`tests/chapters.test.ts`) and the landing watch, the gate and the
  AI's sense of danger (`tests/landingWatch.test.ts`).
- Lake Crossing after the landing watch, the gate rule and the AI's sense of danger (12 ordered pairings, 12
  campaigns each, Normal): Wabanaki 88% (94% before), Haudenosaunee 44%, English 43%, French 25%; west seat 50%.
  The Wabanaki no longer take a town on day 4 (they did in about a fifth of games); games run 10–25 days.
- River basin with the same AI (12 campaigns per ordered pairing): Wabanaki 64%, Haudenosaunee 58%, French 44%,
  English 33%; west seat 51%. A 96-game check of the Wabanaki pairings with the new AI behaviour switched on and
  off gave 65% and 60%: within noise, so the change isn't the cause. The Wabanaki basin share above the 53% below
  needs a bigger rerun. After the canopy and the ford fixes (2026-12-08, 20 games per ordered pairing): Wabanaki
  62%, Haudenosaunee 56%, French 44%, English 38%; west seat 48%: the same within noise.
- The AI played The Three Crossings three times as each faction (`CHAPTERS=1 GAMES=3`), retrying lost chapters up
  to six times: 10 of 12 campaigns won, the carried hero at level 1–3. The French lost chapter 1 to the
  Haudenosaunee most often (one French run never got past it).
- Four-faction balance on the river basin after the start-army pass (variant I: French Habitant Militia 19, English
  Rangers 17, Wabanaki River Hunters 18 and Harpooners 13) and the Fur Traders' Post: 30 AI-vs-AI campaigns per
  ordered pairing at Normal, 60 per pairing (about ±6 points of noise):

  | Pairing | First named wins |
  |---|---|
  | French vs Haudenosaunee | 35% |
  | French vs English | 50% |
  | French vs Wabanaki | 50% |
  | Haudenosaunee vs English | 57% |
  | Haudenosaunee vs Wabanaki | 47% |
  | English vs Wabanaki | 42% |

  Overall: French 45%, Haudenosaunee 56%, English 45%, Wabanaki 53%. The west seat wins 52% (190 of 360); it won
  about 80% of English games before. No stalemates.
- Lake Crossing with boats (12 ordered pairings), before the landing watch: Wabanaki 94%, English 48%,
  Haudenosaunee 41%, French 15%, west seat 48%. See Known issues.

Earlier results (2026-12-06):

- 147 unit tests pass, including every pairing of the four factions playing 12 AI days, every unit recruitable,
  and a sprite file for every unit pose.
- Four-faction balance, first pass: 50 AI-vs-AI campaigns per pairing at Normal, 25 with each faction in the west
  seat (about ±7 points of noise per row):

  | Pairing | First named wins | West seat wins |
  |---|---|---|
  | French vs Haudenosaunee | 48% | |
  | French vs English | 48% | 39 of 50 |
  | French vs Wabanaki | 58% | |
  | Haudenosaunee vs English | 52% | 41 of 50 |
  | Haudenosaunee vs Wabanaki | 42% | |
  | English vs Wabanaki | 44% | |

  Start armies by `armyPower`: French 742, Haudenosaunee 756, English 692, Wabanaki 646 (the Haudenosaunee were
  991 against the French 722 before). Wabanaki games are short, 14–22 days. Easy and Hard not yet run.

Phase 1 results (French and Haudenosaunee only, before the faction pass):

- Browser playtest of the difficulty card, three AI turns and sieges (no way across a wall, storming over it at
  half damage, the gate), no console errors.
- 30 AI-vs-AI campaigns per row, with sieges fought behind real walls (French–Haudenosaunee wins, about ±3 noise per
  row):

  | Row | Wins | By routes | Avg days |
  |---|---|---|---|
  | Normal vs Normal | 2–28 | 11 | 33 |
  | Haudenosaunee Easy | 15–15 | 10 | 39 |
  | Haudenosaunee Hard | 2–28 | 9 | 30 |
  | French Easy | 4–26 | 8 | 34 |
  | French Hard | 20–10 | 9 | 21 |

  No stalemates. Before Phase 1 games took 46–52 days.
- 200 AI-vs-AI battles (standard armies): 106–94.
- Siege report (`SIEGE=1`, 120 armies a side): at a strength ratio of 1.1–1.5 the attackers win 91% / 88% / 27%
  against a French town with walls 0 / 1 / 2, and 82% / 61% / 42% against a Haudenosaunee town.
- Army-strength calibration (`POWER=1`, 700 fresh army pairs): `armyPower` picks the winner 98% of the time,
  French–Haudenosaunee bias 0.002.

## Known issues

- **The Wabanaki still win most Lake Crossing games (88%).** The landing watch, the gate rule and the AI's sense of
  danger stopped the day-4 canoe rush and the defender's hero being caught in the field (94% before). What is left
  is speed: on this map, twice as much forest as open ground, the Wabanaki move through forest at 20 (French and
  English 30) and over fords and portages at 20 (others 40–50). Tests with the harness's tuning switches: with no
  boats at all they still won 45 of 48 games against the French and English; with no boats and French movement
  costs, 15 of 24. Slower canoes, smaller seasonal-camp growth, a 6-day route hold, slower forest alone or a
  moderate slowdown (forest 25, fords 30) each left them at 88–100%. The opposing AI plays badly against a quicker
  rival: it can't catch the Wabanaki army, and the route posts fall to it. The campaign never puts the player
  against a Wabanaki AI on the lake (that chapter's rival is the English or the Haudenosaunee). Accepted for now
  (2026-12-08): the lake is Wabanaki home ground. Levers if it is revisited: an AI that guards home and the route
  posts against a faster rival, or a real cut to Wabanaki forest and ford movement (which also changes the basin).
- **No boats on the river basin.** With a landing on the basin the Wabanaki won 22–23 of 24 games, even with slow
  canoes or boats equal to the others', by raiding behind the French lines by canoe. The basin keeps its ford and
  portage only; boats are a Lake Crossing feature.
- Fixed 2026-12-08: the lake shore near the west landing (and its twin in the east) was water in the grid but
  painted as beach; those tiles are now ground (`tools/lake_layout.py`).
- Fixed 2026-12-08: the seat lean in English pairings (the west seat won about 80% of English games). The start-army
  pass brought the west seat to 52% overall.
- Balance is only checked at Normal; Easy and Hard (which leaned Haudenosaunee in Phase 1) still need a run with
  four factions. The Haudenosaunee result swings a lot on about 20 points of start army.
- The French win 59% on the basin as drawn and the English 39% (2026-12-15): finds reward a quick march. On fresh
  layouts all four are within 46–52%. For the balance pass.
- In winter the town screens stay in autumn: only the maps, the battlefields and the sprites have snow.
- Fixed 2026-12-15: heroes shrank about 7% when they started walking (every hero), and the English riders and the
  Sagamore's group stood differently from how they walked; the dark block of water in the empty English bay; half a
  soldier and palisade stumps on the same screen; background left between some heroes' legs; during the AI's turn the
  side panel showed its heroes and towns, and the log its building and recruiting.
- Art: fixed 2026-12-08: the English level-2 siege wall is now the Star Fort's grey fieldstone and turf (it read as an
  earthwork), and the empty English and Wabanaki town screens have painted meadow instead of a flat copied-grass
  fill (`tools/town_meadow.py`). (Fixed 2026-12-07: the English Star Fort is one stone rampart with bastions, the
  Wabanaki Fortified Palisade is the stockade made stronger in its own style, and the council house is a long bark
  lodge, not cottages.)
- **Map art that doesn't suit the ground under it** (tabled 2026-12-06; found with `tools/map_inplace.py`;
  `tests/mapPlacement.test.ts` lists each one as known and fails on anything new):
  - Fixed 2026-12-07: sprites that brought their own water. Qwen-Image 2.1 edits took it out, keeping the rest of
    each picture: the French town's pond and jetty, the English town's ship and wharf (its palisade closed), the
    Wabanaki town's river and canoe beach, the Riverside Village's shore, the sawmill's stream and waterwheel (now a
    log stack; the lumber camp shares the sprite), and the fishing weir, now a Fishing Camp on dry land. The
    harbours stay on the town screens. Left: "Pentagoet Landing" no longer shows a landing on the map; a creek
    painted into the larger map (Phase 4) could bring the water back where it belongs.
  - Fixed 2026-12-08: objects standing on tree crowns. The 2026-12-07 clearings under them (which showed tree
    trunks below, like a platform) are gone: the crowns are their own layer now and fade over the object.
  - Fixed 2026-12-08: the iron pickup moved from (31,17), behind the lumber camp's mill, to (32,16).
  - Fixed 2026-12-08: walkable basin tiles painted as deep river (the ford's top row, its lower east edge, the
    island's south tip, the west bank further south) are river in the grid now, so no hero looks as if it is
    swimming; the island's north tip (20,6) too. The ford still crosses, and the balance check above didn't move.
    Left as they are: (15,13) and (17,15), stony shallows in the middle of the ford, and a few east-bank river
    tiles painted as dry rock (25, 6–9 and 18–20), where nothing stands. The forest/grass grid is still as laid
    out, not rebuilt from the masks (that would change 154 lake tiles and the balance).
- **Units and portraits regenerated 2026-12-07** with Qwen-Image 2.1 (personal, non-commercial licence; every
  asset is in `art/model-provenance.json`): one repaint pass for all 33 unit sheets and 13 portraits, with real
  transparency and code-drawn shadows, then single-change edits for 16 units whose men changed from pose to pose
  (missing men, swapped clothes, a canoe on dry land, metal-bossed shields). A second sweep the same day compared
  every man across his four poses (face, facial hair, headgear, clothes, weapon, size) and fixed 22 units,
  including faces hidden behind a gun or an arm. What was fixed and the small things
  left (the English units' smoother look, a few reload poses that hold rather than load, one-man defeated poses)
  are in [the review](../art/review-2026-12-07-units-portraits.md); the method is in
  [art-pipeline.md](art-pipeline.md).
- Art review: after a hero portrait shipped with a musket nobody was holding, every new image was rechecked at
  full size (see the sense check in [art-pipeline.md](art-pipeline.md)). Three portraits were redone, and 12 of the
  14 new units had sprite fixes: props (paddle, harpoons, a leftover grenade), the same men in the same clothes in
  every pose, and cut-out holes and halos. Left as is: a few specks too small to see at game size, and the
  Harpooners' tall harpoons draw the men about 20% smaller than other units.
- The palisade (walls 1) does little for a French garrison against Haudenosaunee attackers (91% to 88% at a ratio
  of 1.1–1.5); the full wall does a lot. The map AI counts the palisade as worth nothing and a full wall as 20%
  (`WALL_WORTH`); higher values made it leave its town too thin.
- Battles favour the right-hand seat (about 80/120 in the standard battle test).
- Route hold stays at 4 turns: at 5, routes wins fell from 10 to 3 in 30 games and games ran five days longer.
- Not yet checked by a person: how the recorded sound effects sound (they fire at the right moments).

## Working on it

```bash
npm install
npm run dev                 # http://localhost:5173
npm run check               # typecheck + tests
CAMPAIGN=1 GAMES=10 FACTIONS=english,wabanaki npx vitest run tests/campaign.test.ts --reporter=verbose
BALANCE=1 npx vitest run tests/balance.test.ts --reporter=verbose
```

- Art: the Mac Studio pipeline in [art-pipeline.md](art-pipeline.md) (explore, generate, clean up, `tools/cutout.py`,
  post-process). Heroes on the move: `tools/foot_README.md` and `tools/ride_README.md`. Siege walls are modelled in code:
  `art/incoming/siege-walls/v5/tools/make_walls_v5.py`
  (English and Wabanaki walls: `art/incoming/siege-walls/v6/tools/make_walls_v6.py`). Town layers:
  `tools/town_layers.py`, `tools/town_fill.py`, `tools/town_upgrade.py`.
- Legacy: `tools/gen_art.py`, `tools/cut_all.py` and `tools/gen_music.py` (OpenRouter; key from `OPENROUTER_API_KEY` or `~/.openrouter_key`).
- More reports: `UNITS=1` (unit stat harness), `POWER=1` (army-strength calibration), `SIEGE=1` (attackers' win
  rate at walls 0, 1 and 2); the campaign report takes
  `DIFF` / `DIFF0` (easy, normal, hard) for the Haudenosaunee / French AI.
- Sound conversion used ffmpeg.
- The playable artifact: `npm run build && npm run package:artifact`, then publish `artifact/` to the same
  artifact URL to keep the link.

See [ROADMAP.md](ROADMAP.md) for what comes next.
