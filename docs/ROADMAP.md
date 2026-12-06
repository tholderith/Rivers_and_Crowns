# Rivers & Crowns: roadmap

_Last updated 2026-12-06. Current state: [STATUS.md](STATUS.md)._

Ordered by value for effort. Art is now made on the Mac Studio (see [art-pipeline.md](art-pipeline.md)), so the
OpenRouter costs below are only a guide to how much art a phase needs.

## Phase 1: AI and balance

- [x] AI keeps a garrison home and returns to defend when an enemy hero approaches.
- [x] AI guards the route posts it holds, and plays for the routes win when the enemy town is
      too strong to take.
- [x] Battle AI uses Fieldworks.
- [x] Stat pass for weak early units (Voyageurs, Scouts) and for the six new units.
- [x] Difficulty settings (Easy / Normal / Hard), chosen per AI rival: starting resources, how boldly it
      attacks, how much it keeps at home.
- [x] Route-hold length settled at 4 turns (was 7): at 5, routes wins fell from 10 to 3 in 30 games and games ran
      five days longer.
- [x] Siege walls block movement, with a gate, storming at half damage and manned walls; the AI-vs-AI campaigns
      fight the same sieges as the game.
- [ ] `armyPower` counts unit traits as well as stats: reloading (bows never reload), speed, charge, moving through
      woods. It now rates a unit by health, damage and range only, the likely reason it underrates the Haudenosaunee.
      The formula carries over to new factions without tuning.
- [ ] Rebuild and republish the playable build.
- Check: a given strength ratio wins about as often for either faction (siege report, `POWER=1`); campaigns finish
  with some routes wins and no stalemates. Faction balance itself waits for Phase 5 (see below): tuning two
  factions against each other now would be redone once a third arrives. Starting point recorded on 2026-12-06:
  Normal vs Normal 9–21, Hard 30–0 for the Haudenosaunee against 21–9 for the French.

## Phase 2: Onboarding and feedback (no art cost)

- [ ] Short guided first turn: move, claim a mine, recruit, build.
- [ ] End-of-day summary: income, new recruits, enemy moves you saw.
- [ ] Hotkeys: next hero, end turn, open town; clearer reasons when a tile can't be reached.
- [x] Siege walls drawn as wall art instead of cover hexes, and blocking movement (moved up into Phase 1).
- [ ] Confirm the melee sword cursor and the sound effects in real play.

## Phase 3: Desktop build (no art cost, about a day)

- [ ] Electron wrapper; saves to files in the user's documents folder; fullscreen and Quit.
- [ ] GitHub Actions builds for Windows, macOS and Linux on each release (unsigned to start).
- Option: an installable web app (PWA) first, about an hour, for a desktop window right away.
- Later, if wanted: Steam (needs a $100 fee, achievements and cloud saves).

## Phase 4: Second map or scenario (about $0.50 of art)

- [ ] A new painted basin with a different layout (lake crossing or contested island).
- [ ] Per-scenario setup and goals (e.g. the village starts allied to one side, a two-hero start).
- [ ] Scenario picker on the title screen.

## Phase 5: English colony (about $3–5 of art; top up credit first)

- [ ] About 7 units (4 poses each), 3 heroes with walk cycles, a layered town with ~10 buildings,
      map and town music.
- [ ] Buildings, growth and AI build order.
- [ ] Faction balance across all three (moved here from Phase 1): unit stats, start armies and income tuned so
      every pairing comes out roughly even in 30 AI-vs-AI campaigns, at every difficulty, with Easy and Hard
      mirrored between factions. Includes the right-hand-seat lean in battles and the French palisade.
- Theme from the design docs: productive ports, organised infantry, expensive artillery.

## Later

- Wabanaki: coastal and river mobility, spread-out settlements.
- Boats on the adventure map.
- More independent communities and agreement types.
- A short campaign linking scenarios.

## Tooling debt

- [x] Walk-cycle scripts in `tools/` (`walk_prepare.py`, `walk_normalise.py`, `walk_preview.py`, `walk_README.md`).
- [x] Artifact packaging script (`npm run package:artifact`).
- [x] Studio cutout script as a CLI (`tools/cutout.py`).
