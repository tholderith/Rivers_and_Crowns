# Rivers & Crowns: roadmap

_Last updated 2026-12-15. Current state: [STATUS.md](STATUS.md)._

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
- [ ] Faction balance across all four (moved here from Phase 1). Second pass done 2026-12-08 on the basin at
      Normal, 60 campaigns per pairing: every faction wins 45–56%, the west seat 52% (it won about 80% of English
      games before). Still to do: French vs Haudenosaunee (35%); Easy and Hard with four factions; the
      right-hand-seat lean in battles; the French palisade. With the faction commands (2026-12-15, 240 games):
      Wabanaki 61%, Haudenosaunee 52%, English 45%, French 42%. The Wabanaki on the Lake Crossing (88% after the landing
      watch, 94% before) are accepted for now as home ground; see STATUS known issues.

## Phase 3: Onboarding and feedback (no art cost)

- [x] Short guided first turn: move, claim a mine, recruit, build (a checklist coach, once per browser).
- [x] End-of-day summary: income, new recruits, enemy moves you saw (a morning report).
- [x] Hotkeys: next hero, end turn, open town; clearer reasons when a tile can't be reached.
- [x] Siege walls drawn as wall art instead of cover hexes, and blocking movement (moved up into Phase 1).
- [x] Confirm the melee sword cursor in real play (checked in a live fight). The sound effects fire at the right
      moments; how they sound still needs a person to listen.

## Phase 4: Second map or scenario (about $0.50 of art)

- [x] A new painted basin with a different layout: the Lake Crossing (2026-12-07).
- [x] A larger map than the basin's 40×26 tiles: the lake is 48×32, painted in six pieces and stitched; an AI day
      takes a median 0.4 s. The plan as written: a larger map than 40×26 tiles (1920×1248 px at 48 px a tile). Check first:
      - the painting: the Studio may not paint that size in one image at full detail, so it may need painting in
        tiles or extending outward; check the joins at full size;
      - AI turn time: an AI day already takes up to about 5 s, so time a few AI days on the bigger map.
      Paint water where the water features sit (mills, weir, village), which also fixes that known issue in
      STATUS.md.
- [x] Treetops as their own layer (2026-12-08): both maps are a ground painting (the trees taken off it in
      overlapping pieces by the image editor, `tools/map_canopy.py`) plus the tree crowns, cut into half-tile pieces
      and drawn in row order with the objects and heroes, so a hero walks behind a tall oak and in front of the
      tree below her. The crowns fade smoothly near heroes and anything you can click (a shader on each row of
      crowns). The clearings under objects in the woods are gone, and the treetop mask now comes from the crowns.
      Not done: rebuilding the forest/grass grid from the masks, which would turn 154 lake forest tiles to grass and
      change the balance; only the places where water and land disagreed were fixed.
- [x] Per-scenario setup and goals (`src/data/scenarios.json`: the Village Treaty and Race for the Island).
- [x] Scenario picker on the title screen.

## Phase 5: Rivers, neighbours and a campaign

- [x] Boats on the adventure map: any hero boards at a landing and pays their faction's fee; Wabanaki canoes cost
      less, move further and are carried over portages. Landings on the Lake Crossing only: on the basin, canoe raids
      made the Wabanaki win 22 of 24 games. Known issue: the Wabanaki win 88% of lake games (94% before the landing
      watch, the gate rule and the AI's sense of danger, 2026-12-08).
- [x] More independent communities, and more kinds of agreement with them: fishing villages (boatmen) on the lake,
      the Fur Traders' Post (fur contract, scouts, iron and timber) on the basin; all data in
      `src/data/communities.json`, all used by the AI.
- [x] A short campaign linking the scenarios: The Three Crossings, three chapters (basin, lake, treaty) playable as
      any faction against the other three in turn; the best hero's level, skills and half of each stack carry over.

## Phase 6: Depth and replay (suggested 2026-12-15)

- [x] Finish battle, and leaving a fight to your officers from the map.
- [x] Three named save slots, with export and import.
- [x] One battle command of its own for each faction.
- [x] Things to find on the map: hero equipment and short events with a choice (2026-12-15).
- [x] More battlefields: woods and rocks varied by seed, a river crossing (2026-12-15).
- [x] Randomised setups: guards, mines and pickups shuffled within fair limits (2026-12-15).
- [x] Seasons: autumn into winter, frozen fords, winter paintings of both maps and every battlefield (2026-12-15).
- [x] A real gallop in eight directions for the three mounted heroes (2026-12-15).
- [x] The same for the nine heroes on foot: the whole party walks, in eight directions (2026-12-15).
- [ ] Snow on the town screens in winter; more than 12 events; a winter campaign chapter.
- [ ] Before sharing widely: watch two or three people play; ask Haudenosaunee and Wabanaki readers to look at the
      names, art and words.

## Later

- [x] Installable web app (2026-12-09): manifest and icons, a service worker that downloads the whole game (about
      70 MB) to play offline, an install button and a "Restart to update" offer on the title screen; an update
      downloads only the files that changed. Needs a real web address to install from (`npm run preview` on this
      computer works; the claude.ai artifact can't run a service worker).
- Desktop build (moved from Phase 3, about a day): Electron wrapper with saves in the documents folder, fullscreen
  and Quit; GitHub Actions builds for Windows, macOS and Linux (unsigned to start). Steam if wanted ($100 fee,
  achievements and cloud saves).

## Tooling debt

- [x] Scripts for heroes on the move in `tools/` (`foot_README.md`, `ride_README.md`; the first walk-strip scripts are gone).
- [x] Artifact packaging script (`npm run package:artifact`).
- [x] Studio cutout script as a CLI (`tools/cutout.py`).
- [x] Favicon.
