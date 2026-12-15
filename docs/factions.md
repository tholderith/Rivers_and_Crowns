# New factions: English colony and Wabanaki (draft for review)

_Draft 2026-12-06. Numbers are starting points for the balance pass, not final._

Both factions reuse the existing battle traits where they fit. Each adds one new rule so it plays differently,
and keeps the weakness the design doc gives it. The Wabanaki come without boats: their river reach shows on the
map through fords and portages, and their spread-out settlements through growth.

Existing traits used below: `musket` (reloads), `skirmish` (moves up to 2 hexes and fires), `drilled` (moves and
reloads), `woodland`, `rapid` (bows, never reload), `ambush` (+25% from woods), `charge` (+25% after moving 3+),
`grapeshot`, `colours`, `inspire`, `bayonet`, `heavy`.

## English colony

Productive ports, organised infantry, expensive artillery. Strong where developed, but heavy armies move slowly.

**New rules**
- **Platoon fire** (battle trait, id `platoon`; not to be confused with the hero's Coordinated Volley): +25% damage when the unit fires without having moved this turn. It mirrors
  `charge`: the line hits hardest standing still.
- **Slow on the march** (map): English heroes move 20 a day instead of 22, and forest costs them 30 like the French.
- **Developed towns** (economy): the harbour and market give more coin than the other factions' trade buildings.
  The English fall behind early and pull ahead once built up.

**Units** (tiers 1, 2, 3, 3, 4, 4, 5, matching the other two factions)

| Id | Unit | Tier | HP | Atk | Def | Dmg | Spd | Range | Traits | Growth |
|---|---|---|---|---|---|---|---|---|---|---|
| U-EN-02 | Provincial Militia | 1 | 5 | 3 | 4 | 2–3 | 4 | 5 | musket | 12 |
| U-EN-03 | Rangers | 2 | 6 | 5 | 3 | 3–4 | 6 | 6 | musket, woodland, skirmish | 6 |
| U-EN-01 | Redcoat Regulars | 3 | 8 | 6 | 7 | 4–6 | 4 | 6 | musket, drilled, bayonet, platoon | 5 |
| U-EN-04 | Pioneers | 3 | 11 | 5 | 7 | 3–5 | 4 | 0 | heavy | 4 |
| U-EN-05 | Provincial Troopers | 4 | 12 | 8 | 5 | 5–8 | 7 | 0 | charge | 3 |
| U-EN-06 | Marines | 4 | 11 | 7 | 7 | 4–6 | 4 | 6 | musket, bayonet, platoon | 3 |
| U-EN-07 | Royal Artillery | 5 | 45 | 10 | 7 | 16–24 | 2 | 11 | musket, grapeshot, heavy | 1 |

U-EN-01 (redcoat line) and U-EN-02 (New England militia) already have sprite sheets from the prototype. The setting
is around 1700 (Queen Anne's War), so the roster avoids later units such as Highland regiments: Rangers follow
Benjamin Church's companies, Troopers the mounted New England companies, Marines the sea soldiers of the 1710 Port
Royal expedition.

**Heroes** (3; portraits and map walk cycles)
- Colonel of Foot: Leadership, leans Command.
- Provincial Captain: Logistics, leans Defence.
- Ranger Captain: Pathfinding, leans Attack.

**Town** (about 10 buildings): Palisade → Star Fort (walls), Barracks (Militia, Pioneers), Ranger Camp (Rangers),
Regimental Depot (Regulars, Troopers; +50% growth), Harbour (+coin; Marines), Market (+coin, needs Harbour), Farms
(+provisions), Foundry (+iron; Royal Artillery).

## Wabanaki

Coastal and river mobility, spread-out settlements, flexible trade. They reach across many waterways, but massing
forces takes planning.

**New rules**
- **Canoe country** (map): fords and portages cost Wabanaki heroes the same as open ground (20, not 40 and 50).
  This is the river reach without boats.
- **Seasonal camps** (growth): town growth is 25% lower, but each mine or route post they hold adds 10% (up to
  +50%). Holding the network pays; one big army in one place is hard to raise.
- **Light and quick** (battle): no new trait. The faction leans on `skirmish`, `rapid`, `charge` and `woodland`, with
  low hit points and high speed.

**Units**

| Id | Unit | Tier | HP | Atk | Def | Dmg | Spd | Range | Traits | Growth |
|---|---|---|---|---|---|---|---|---|---|---|
| U-WB-01 | River Hunters | 1 | 4 | 4 | 2 | 2–3 | 6 | 5 | musket, woodland | 11 |
| U-WB-02 | Harpooners | 2 | 6 | 5 | 3 | 2–4 | 6 | 3 | rapid, woodland | 7 |
| U-WB-03 | Canoe Raiders | 3 | 8 | 6 | 4 | 3–5 | 7 | 0 | charge, woodland | 5 |
| U-WB-04 | Coast Watchers | 3 | 7 | 6 | 4 | 3–5 | 6 | 6 | musket, woodland, skirmish | 5 |
| U-WB-05 | Musket Hunters | 4 | 9 | 7 | 5 | 5–8 | 5 | 8 | musket, woodland, ambush | 3 |
| U-WB-06 | War Party | 4 | 11 | 8 | 4 | 4–7 | 6 | 0 | charge, woodland | 3 |
| U-WB-07 | Sagamore's Band | 5 | 20 | 9 | 6 | 6–10 | 6 | 6 | musket, woodland, inspire, skirmish | 2 |

**Heroes**
- Sagamore: Leadership, leans Command.
- River Guide: Pathfinding, leans Attack.
- Trader: Diplomacy, leans Defence.

**Town** (about 10 buildings): Palisade → Fortified Palisade, Canoe Landing (Hunters, Harpooners), Fishing Weirs
(+provisions), Wigwam Village (Raiders, Coast Watchers; +50% growth), Trade Landing (+iron), Coastal Trade
(+coin, replaces it), Council House (Musket Hunters, War Party), Sagamore's Lodge (Sagamore's Band).

## Faction commands (2026-12-15)

One battle command only the faction's heroes give, next to the shared Rally, Coordinated Volley and Fieldworks. Each
leans on how the faction already fights; costs are in command points, one command a round.

| Faction | Command | Cost | Effect |
|---|---|---|---|
| New France | Press On | 2 | A unit that has already acted acts again this round, reloaded if no enemy is next to it |
| Haudenosaunee | Sudden Rush | 1 | No one strikes back at your melee units for the rest of the round |
| English Colony | Make Ready | 2 | Every unloaded unit with no enemy next to it reloads at once |
| Wabanaki | Slip Away | 1 | The unit to move, if an enemy is next to it, moves up to 3 hexes and still takes its turn |

Tried and dropped: Slip Away for any unit. As a 3-hex head start for melee it won the Wabanaki 65% instead of 30%
against equal English armies and cost them games against the French, where the AI used it to run into fire.

## Code work (no art needed)

The game hard-codes two factions in about 15 places: start screen, faction colours, music tracks, siege walls and
backgrounds, town hero, garrison, growth, AI build order, forest cost. The first step makes all of these come from
the faction's data, then adds a start-screen choice of faction for each side. On the current map the two towns take
whichever faction their player picks.

## Art per faction

- 7 units, 4 poses each (ready, attack, reload, defeated), on the battle hex grid and facing the direction of play.
- 3 hero portraits and a map walk cycle.
- Layered town screen: the town painting plus about 10 building layers.
- Siege battlefield background and wall slices (level 1 and 2, with a gate).
- Map and town music (2 tracks).
- Faction colour, flag and map town sprite.

## Balance

With four factions there are six pairings. Each one runs 30 AI-vs-AI campaigns per seat at each difficulty, aiming
for roughly even results with Easy and Hard mirrored. Start with the start armies, compared by `armyPower`.
