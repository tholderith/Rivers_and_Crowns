# Rivers & Crowns: development status

_Last updated 2026-12-06 · `main` at `2c39b02` · [play the current build](https://claude.ai/artifact/FueUfCZq7Kuejc8hN91gi8)_

A HoMM II-style turn-based strategy game set in a fictional river basin inspired by northeastern
North America around 1700. This is a personal project; none of it is meant as real history.

## At a glance

| | |
|---|---|
| Playable | Two factions (New France, Haudenosaunee) on one river map, vs AI or hotseat |
| Code | ~3,900 lines of TypeScript in `src/` (Vite, PixiJS v8, plain HTML/CSS UI) |
| Tests | 81 passing (Vitest), plus gated AI-vs-AI reports (`BALANCE=1`, `CAMPAIGN=1`) |
| Units | 19: 7 per faction + 5 neutral guards |
| Heroes | 6 (3 per faction), each with a portrait, a map figure and a walk cycle |
| Art spend | $7.22 of $10 OpenRouter credit used; about $2.78 left |

## What the game has now

### Battles (`src/sim/battle.ts`, `src/render/battleView.ts`)
- 11×7 hex field with woods (cover, half damage), rocks and field works.
- Fire and reload: muskets must reload after shooting; bows never do. Skirmishers can move and fire.
- Melee with strike-backs, charge bonuses, morale, units that steady or inspire their neighbours.
- Hero Command abilities: Rally, Coordinated Volley, Fieldworks (one per round).
- Hero skills feed in: Leadership (morale), Marksmanship (ranged), Tactics (melee).
- Town sieges: walls become cover lines; a French town with Artillery adds a gun to its defence.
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

### AI (`aiTarget`, `aiManageTowns`, `aiChooseSkills`)
- Moves every hero, strongest first; builds from a set order; recruits; hires a second hero;
  picks skills; uses the village; contests the river-route posts and tries to break a rival's hold.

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

## Latest test results (2026-11-18/19)

- 81 unit tests pass.
- 10 AI-vs-AI campaigns: French 5, Haudenosaunee 5; 8 won by town capture, 2 by river routes;
  average 10.4 days.
- 200 AI-vs-AI battles (standard armies): 100–100.
- Browser playtests (Playwright): hiring, skill choice, village, AI turns, save/continue, all six
  new units in battle, map and battle cursors. No console errors.

## Known issues

- The AI still mostly plays for the town; it doesn't deliberately set up a routes win, and it
  leaves its home town thinly garrisoned.
- The route hold was cut from 7 to 4 turns so it can matter before towns fall. Revisit once the
  AI defends better.
- The battle AI never uses Fieldworks.
- Siege walls are drawn as cover hexes, not as wall art.
- Some early units barely survive AI-vs-AI battles (Voyageurs, Scouts): worth a stat pass.
- Not yet checked by a person: the melee sword cursor in a live fight, and how the recorded
  sound effects sound.
- The walk-cycle generation and frame-normalising scripts were run from a temporary folder in
  the cloud environment and are **not in the repo**. Re-create them in `tools/` before making
  more walk cycles (the approach: one 4:1 sheet per hero with the idle sprite, portrait and style
  anchor as references, cut with `tools/cut_sprites.py`, then scaled to the idle sprite's height
  and aligned on a common baseline).

## Working on it

```bash
npm install
npm run dev                 # http://localhost:5173
npm run check               # typecheck + tests
CAMPAIGN=1 GAMES=10 npx vitest run tests/campaign.test.ts --reporter=verbose
BALANCE=1 npx vitest run tests/balance.test.ts --reporter=verbose
```

- Art: `python3 tools/gen_art.py <IDs> --budget <usd>` then `python3 tools/cut_all.py <IDs>`.
  Needs Pillow and `OPENROUTER_API_KEY` (in the cloud environment a proxy supplied it; set it
  yourself when working locally). Every call is logged in `art/incoming/_spend.json`.
  Run several jobs at once only with credit headroom: OpenRouter refuses parallel calls that
  could together exceed the balance.
- Music: `tools/gen_music.py` (Lyria 3 via OpenRouter, about $0.08 a track).
- Sound conversion used ffmpeg.
- The playable artifact is a copy of `dist/` with `index.html` reduced to its head and body
  contents; publish it to the same artifact URL to keep the link.

See [ROADMAP.md](ROADMAP.md) for what comes next.
