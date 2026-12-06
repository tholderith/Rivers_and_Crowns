# Rivers & Crowns: roadmap

_Last updated 2026-12-06. Current state: [STATUS.md](STATUS.md)._

Ordered by value for effort. Phases 1 and 2 cost no art credit; later phases need some.

## Phase 1: AI and balance (no art cost)

- [ ] AI keeps a garrison home and returns to defend when an enemy hero approaches.
- [ ] AI guards the route posts it holds, and plays for the routes win when the enemy town is
      too strong to take.
- [ ] Battle AI uses Fieldworks.
- [ ] Stat pass for weak early units (Voyageurs, Scouts) and for the six new units.
- [ ] Difficulty settings (Easy / Normal / Hard): AI starting resources and how boldly it attacks.
- [ ] Decide the route-hold length (now 4 turns; was 7) once the AI defends properly.
- Check: 30 AI-vs-AI campaigns roughly even, with some routes wins; balance test near 50/50.

## Phase 2: Onboarding and feedback (no art cost)

- [ ] Short guided first turn: move, claim a mine, recruit, build.
- [ ] End-of-day summary: income, new recruits, enemy moves you saw.
- [ ] Hotkeys: next hero, end turn, open town; clearer reasons when a tile can't be reached.
- [ ] Siege walls drawn as wall art instead of cover hexes.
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
- [ ] Buildings, growth and AI build order; three-way balance tests.
- Theme from the design docs: productive ports, organised infantry, expensive artillery.

## Later

- Wabanaki: coastal and river mobility, spread-out settlements.
- Boats on the adventure map.
- More independent communities and agreement types.
- A short campaign linking scenarios.

## Tooling debt

- [ ] Commit the walk-cycle generation and frame-normalising scripts to `tools/` (they were lost
      with the cloud scratch folder; see STATUS.md).
- [ ] Commit the artifact packaging step as a script (copy `dist/`, strip `index.html`).
