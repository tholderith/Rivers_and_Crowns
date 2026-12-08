# Rivers & Crowns: roadmap

_Last updated 2026-12-07. Current state: [STATUS.md](STATUS.md)._

**Overnight run, decided 2026-12-07:** finish Phase 2, then Phases 3, 4 and 5 without stopping for review. Commit and
push after each item once checks pass; republish the playable build at the end of each phase. What can't be done
well goes into STATUS.md as a known issue. Paid generation (OpenRouter) up to $5 in all, logged in the music README.
Choices: Phase 4's map is a **lake crossing**; Phase 5's boats are open to **every faction, Wabanaki canoes best**
(cheaper, faster, carried over portages); the campaign is **three chapters playable as any faction**.

Ordered by value for effort. Art is now made on the Mac Studio (see [art-pipeline.md](art-pipeline.md)), so the
OpenRouter costs below are only a guide to how much art a phase needs.

## Phase 1: AI and balance (done 2026-12-06)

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
- [x] `armyPower` counts unit traits as well as stats (bows, skirmish, charge, colours, woodland, grapeshot, musket and
      bayonet shooters, speed), fitted on 1,400 battles. French–Haudenosaunee bias on fresh battles: 0.030 → 0.002.
      The formula carries over to new factions without tuning.
- [x] Playable build republished (walls, ford fix, `armyPower`, favicon).
- Check passed: a given strength ratio wins about as often for either faction (`POWER=1` bias 0.002; siege report with
  no walls at a ratio of 1.1–1.5: 91% / 82%, was 95% / 66%); campaigns finish with routes wins and no stalemates.
  Faction balance itself waits for Phase 2 (see below). Starting point on 2026-12-06, 30 campaigns a row: Normal vs
  Normal 2–28, Hard 2–28 for the Haudenosaunee against 20–10 for the French. With a fair measure the Haudenosaunee
  start army is 991 against 722 (the old measure said 862 against 694); the old measure's lean towards the French
  had hidden part of this.

## Phase 2: New factions, English colony and Wabanaki (art made on the Mac Studio)

Design: [factions.md](factions.md). The Wabanaki come without boats: fords and portages carry their river reach.

- [x] Factions from data: remove the two-faction hard-coding (start screen, colours, music, siege walls and
      backgrounds, town hero, garrison, growth, AI build order, forest cost); pick a faction for each side.
- [x] English colony: 7 units, 3 heroes, town with 10 buildings, Platoon fire trait, slow march, developed-town income.
- [x] Wabanaki: 7 units, 3 heroes, town with 10 buildings, canoe country (fords and portages), seasonal-camp growth.
- [ ] Art for both: done for unit poses (Studio edits of existing sheets), hero portraits and map figures, layered
      towns, siege backgrounds and walls, map town sprites. Music (2 tracks each) and hero walk cycles done. Still to do:
      the weak spots listed in [STATUS.md](STATUS.md).
- [x] Buildings, growth and AI build order for both.
- [ ] Faction balance across all four (moved here from Phase 1). First pass done at Normal, 50 campaigns per
      pairing: every pairing within 42–58%, start armies trimmed (Haudenosaunee 756, French 742, English 692,
      Wabanaki 646). Still to do: the west seat wins about 80% of English pairings; Easy and Hard with four
      factions (mirrored between factions); the right-hand-seat lean in battles; the French palisade.

## Phase 3: Onboarding and feedback (no art cost)

- [x] Short guided first turn: move, claim a mine, recruit, build (a checklist coach, once per browser).
- [x] End-of-day summary: income, new recruits, enemy moves you saw (a morning report).
- [x] Hotkeys: next hero, end turn, open town; clearer reasons when a tile can't be reached.
- [x] Siege walls drawn as wall art instead of cover hexes, and blocking movement (moved up into Phase 1).
- [ ] Confirm the melee sword cursor and the sound effects in real play.

## Phase 4: Second map or scenario (about $0.50 of art)

- [ ] A new painted basin with a different layout: a lake crossing (decided 2026-12-07).
- [ ] A larger map than today's 40×26 tiles (1920×1248 px at 48 px a tile). Check first:
      - the painting: the Studio may not paint that size in one image at full detail, so it may need painting in
        tiles or extending outward; check the joins at full size;
      - AI turn time: an AI day already takes up to about 5 s, so time a few AI days on the bigger map.
      Paint water where the water features sit (mills, weir, village), which also fixes that known issue in
      STATUS.md.
- [ ] Treetops as their own layer, so things can stand partly behind trees. Paint the map in two layers from the
      start: the ground (with the ground under the trees painted too) and the tree crowns, cut into separate trees
      or rows of trees so each can be drawn in order with the objects and heroes. Fade the crowns near heroes and
      anything you can click. Then the clearings under objects in the woods (`src/render/placement.ts`) can go,
      and heroes stop walking over the treetops. Make the terrain grid from the painting's masks
      (`tools/map_masks.py`) so walkable ground and painted ground match.
- [ ] Per-scenario setup and goals (e.g. the village starts allied to one side, a two-hero start).
- [ ] Scenario picker on the title screen.

## Phase 5: Rivers, neighbours and a campaign

- [ ] Boats on the adventure map (would add to the Wabanaki river play): any hero boards at a landing; Wabanaki
      canoes cost less, move further and are carried over portages.
- [ ] More independent communities, and more kinds of agreement with them.
- [ ] A short campaign linking the scenarios (needs Phase 4's scenarios and scenario picker): three chapters,
      playable as any of the four factions; the hero's level and skills and part of his army carry over.

## Later

- Desktop build (moved from Phase 3, about a day): Electron wrapper with saves in the documents folder, fullscreen
  and Quit; GitHub Actions builds for Windows, macOS and Linux (unsigned to start). Quicker option: an installable
  web app (PWA), about an hour. Steam if wanted ($100 fee, achievements and cloud saves).

## Tooling debt

- [x] Walk-cycle scripts in `tools/` (`walk_prepare.py`, `walk_normalise.py`, `walk_preview.py`, `walk_README.md`).
- [x] Artifact packaging script (`npm run package:artifact`).
- [x] Studio cutout script as a CLI (`tools/cutout.py`).
- [x] Favicon.
