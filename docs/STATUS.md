# Rivers & Crowns: development status

_Last updated 2026-12-06 · end of Phase 1 (AI and balance) · [play the current build](https://claude.ai/artifact/FueUfCZq7Kuejc8hN91gi8)_

A HoMM II-style turn-based strategy game set in a fictional river basin inspired by northeastern
North America around 1700. This is a personal project; none of it is meant as real history.

## At a glance

| | |
|---|---|
| Playable | Two factions (New France, Haudenosaunee) on one river map, vs AI or hotseat |
| Code | ~4,700 lines of TypeScript in `src/` (Vite, PixiJS v8, plain HTML/CSS UI) |
| Tests | 108 passing (Vitest), plus gated reports (`BALANCE=1`, `CAMPAIGN=1`, `UNITS=1`, `POWER=1`) |
| Units | 19: 7 per faction + 5 neutral guards |
| Heroes | 6 (3 per faction), each with a portrait, a map figure and a walk cycle |
| Art | Made on the Mac Studio (local models, no per-image cost; [art-pipeline.md](art-pipeline.md)). The old OpenRouter scripts are kept as legacy ($2.78 of credit left). |

## What the game has now

### Battles (`src/sim/battle.ts`, `src/render/battleView.ts`)
- 11×7 hex field with woods (cover, half damage), rocks and field works.
- Fire and reload: muskets must reload after shooting; bows never do. Skirmishers can move and fire.
- Melee with strike-backs, charge bonuses, morale, units that steady or inspire their neighbours.
- Hero Command abilities: Rally, Coordinated Volley, Fieldworks (one per round).
- Hero skills feed in: Leadership (morale), Marksmanship (ranged), Tactics (melee).
- Town sieges: the town's walls are cover hexes in column 8, drawn as wall art along the attackers' edges of those
  hexes (palisade or stone rampart; level 2 has a gate). A French town with Artillery adds a gun to its defence.
- A scoring battle AI; AI-vs-AI fights auto-resolve.
- HoMM-style cursors: boot (move), crosshair or arrow (fire, with a "½" badge for half damage),
  a sword pointing the way the blow lands, flag (Rally), spade (Fieldworks).

### Adventure map (`src/sim/world.ts`, `src/render/mapView.ts`, `src/ui/mapScreen.ts`)
- 40×26 tile map over a painted basin; the ford and the portage are the only river crossings.
- Scrolling, zooming camera; minimap; fog of war; town labels.
- Up to 3 heroes per side: hire in a town (1,500 coin), select from the sidebar or map, swap
  troops between adjacent heroes. Defeated heroes return to the hire pool.
- Experience and levels: each level offers a choice of two skills from eight, three levels each
  (Pathfinding, Logistics, Scouting, Leadership, Marksmanship, Tactics, Diplomacy, Surgery).
- Mines with daily income, pickups, a lookout tower, neutral guards with zones of control.
- Riverside Village (independent): alliance (weekly warriors), guides (forest at grass cost for
  the week), weekly trade.
- Two victories: capture the enemy town, or hold the ford blockhouse, portage camp and Island
  Trading Post at the start of 4 of your turns in a row. Elimination also ends the game.
- Cursor and target ring show what a click does (move, enter, attack, claim, pick up, talk,
  visit, exchange); the tooltip starts with the same action for touch screens.
- Save button, autosave at the start of each human turn, Continue on the title screen.

### Towns
- Ten buildings per faction, drawn onto the town painting as they are built (layered art).
- Dwellings, income, growth, sight, movement and wall buildings; either/or branches.
- Weekly recruits, garrison management, hero hiring tab.

### AI (`src/sim/mapAi.ts`, `src/sim/ai.ts`)
- One shared turn loop for every AI player. Moves every hero, strongest first; builds from a set order; recruits;
  hires up to three heroes; picks skills; uses the village.
- Keeps a home garrison and runs home when it sees a threat; guards and retakes the river-route posts and plays for
  the routes win when the enemy town is too strong; a friendly hero on a one-tile crossing steps aside.
- Judges fights with `armyPower`, a per-figure strength calibrated on 1,500 simulated battles (96% of outcomes
  predicted, against 83% for the old hp × damage sum).
- Difficulty per AI rival, picked on the title card: **Easy** starts short of materials, wants a bigger edge and
  keeps more at home; **Hard** starts with extra coin, iron and provisions, fights at a slimmer edge and travels
  light. The rules are the same for every level.
- Battle AI values targets by fighting strength, weighs the danger at the hex it ends on, and uses Rally, Volley and
  Fieldworks.

### Audio
- Eight Lyria 3 music tracks with a crossfading player (title, map per faction, town per
  faction, battle, victory, defeat).
- Recorded sound effects in `public/assets/sfx/` (credits in `CREDITS.md` there and on the title
  screen): Oculus Audio Pack 01 (CC BY 4.0), Kenney packs (CC0), Musket Mod shots (MIT/CC0).
  Synthesized fallbacks in `src/audio/sfx.ts`; hoofbeats are still synthesized.

## Content

| Side | Units |
|---|---|
| New France | Habitant Militia, Voyageurs, Troupes de la Marine, Colour Party, Field Gun, **Grenadiers**, **Mounted Militia** |
| Haudenosaunee | Scouts, Bowmen, Musket Warriors, Club Warriors, War Captain's Band, **Sharpshooters**, **Slat-Armour Guards** |
| Neutral | Wolves, Black Bear, Deserters, **Catamount**, **River Brigands** |

Heroes: Élise Marchand (Leadership), Antoine Lefèvre (Logistics), Jean-Baptiste Roy
(Pathfinding); War Captain (Tactics), Clan Mother (Diplomacy), Pathfinder (Scouting).

## Latest test results (2026-12-06)

- 108 unit tests pass; browser playtest of the difficulty card, three AI turns and all four sieges, no console
  errors apart from a missing favicon.
- 30 AI-vs-AI campaigns per row (French–Haudenosaunee wins, about ±3 noise per row):

  | Row | Wins | By routes | Avg days |
  |---|---|---|---|
  | Normal vs Normal | 11–19 | 8 | 31 |
  | Haudenosaunee Easy | 28–2 | 16 | 27 |
  | Haudenosaunee Hard | 2–28 | 10 | 26 |
  | French Easy | ROW_E0 |
  | French Hard | 22–8 | 11 | 22 |

  No stalemates. Before Phase 1 games took 46–52 days.
- 200 AI-vs-AI battles (standard armies): 106–94.

## Known issues

- Normal vs Normal leans Haudenosaunee (about 11–19); their start army is stronger by the new measure (862 against
  694). Worth a look at the French start or the Lumber Camp's income.
- Hard is stronger for the Haudenosaunee than for the French (28–2 against 22–8).
- Battles favour the right-hand seat (about 80/120 in the standard battle test).
- ROUTE_NOTE
- Not yet checked by a person: the melee sword cursor in a live fight, and how the recorded sound effects sound.
- The favicon is missing (a 404 on every page load).

## Working on it

```bash
npm install
npm run dev                 # http://localhost:5173
npm run check               # typecheck + tests
CAMPAIGN=1 GAMES=10 npx vitest run tests/campaign.test.ts --reporter=verbose
BALANCE=1 npx vitest run tests/balance.test.ts --reporter=verbose
```

- Art: the Mac Studio pipeline in [art-pipeline.md](art-pipeline.md) (explore, generate, clean up, `tools/cutout.py`,
  post-process). Walk cycles: `tools/walk_README.md`. Siege walls are modelled in code:
  `art/incoming/siege-walls/v5/tools/make_walls_v5.py`.
- Legacy: `tools/gen_art.py`, `tools/cut_all.py` and `tools/gen_music.py` (OpenRouter; need `OPENROUTER_API_KEY`).
- More reports: `UNITS=1` (unit stat harness), `POWER=1` (army-strength calibration); the campaign report takes
  `DIFF` / `DIFF0` (easy, normal, hard) for the Haudenosaunee / French AI.
- Sound conversion used ffmpeg.
- The playable artifact: `npm run build && npm run package:artifact`, then publish `artifact/` to the same
  artifact URL to keep the link.

See [ROADMAP.md](ROADMAP.md) for what comes next.
