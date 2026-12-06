# Siege walls

Phase 1 (style samples, below) chose the look; phase 2 put the approved pieces in the game.

## Phase 2: in the game

Approved mix: French palisade A, French stone rampart A, Haudenosaunee palisade A, Haudenosaunee
fortified palisade B (MOSS). Shipped as card **B-10** (`public/assets/sprites/B-10/`, WebP at
2x on-screen size, written by `tools/make_game.py`):

| File | Piece | On-screen width | Anchor (ground-line midpoint) |
|---|---|---|---|
| B-10-01 | French palisade, walls 1 | 125.5 px | 0.498, 0.850 |
| B-10-02 | French stone rampart, walls 2 | 148.7 px | 0.497, 0.733 |
| B-10-03 | French rampart gateway (entrance gap, walls 2) | 206.4 px | 0.499, 0.797 |
| B-10-04 | Haudenosaunee palisade, walls 1 | 153.3 px | 0.498, 0.768 |
| B-10-05 | Haudenosaunee fortified palisade, walls 2 | 160.7 px | 0.498, 0.790 |
| B-10-06 | Haudenosaunee entrance (entrance gap, walls 2) | 160.9 px | 0.497, 0.730 |

Entrance pieces are edits of the accepted walls-2 pieces (drawn at the same scale as them):

- B-10-03: edit (seed 1447930542) of the French rampart A image (20261206-102028...):
  "Turn the middle of this fieldstone rampart into an open gateway: two square stone gate pillars
  with a wide clear gap between them, and two heavy plank timber doors swung fully open against the
  inside of the pillars. Keep the same diagonal direction, length, camera, stone texture, colours,
  pixel-art style, dark outlines and flat parchment background. The ground in the gateway is
  clear." -> 20261206-110413_edit_rc-siege-fr-gate-edit-1_s1447930542.png
- B-10-06: edit (seed 1554482143) of the cleaned Haudenosaunee fortified B image (20261206-103811...):
  "Split this palisade into an entrance: remove the middle third of the palisade completely so there
  is a wide clear gap of bare parchment ground in the middle, and close off the two remaining short
  ends with a row of posts each, so they look like two short separate palisade sections facing each
  other across an open passage. Keep the same diagonal direction, camera, log texture, colours,
  pixel-art style, dark outlines and flat parchment background."
  -> 20261206-110437_edit_rc-siege-hd-entrance-edit-1_s1554482143.png

Code:

- `src/sim/battle.ts`: `BattleState.walls?: { faction, level }`, which is plain data. The rules don't
  read it: wall hexes are still `works` and give cover exactly as before (test in
  `tests/battle.test.ts`, "town walls are cover like fieldworks").
- `src/ui/mapScreen.ts`: a town siege sets `bst.walls = { faction: defenderFaction, level }` next to
  `bst.works`.
- `src/render/assets.ts`: `SIEGE_WALLS` (piece per faction and level, plus the entrance), and the
  textures are preloaded with the battle.
- `src/render/battleView.ts` `buildWalls`: when `st.walls` is set, every works hex present at build
  time gets the faction's wall piece. The piece is anchored at x = column x + HW/4 - 10 (the same
  for even and odd rows, so the wall is one straight line) and y = hex centre + 30, with zIndex
  hex centre y + 39, just under units on that hex. At level 2, every gap between the first and last
  wall row of a column gets the entrance piece, as decoration only. Fieldworks dug during the
  battle still get the fence prop.

In-game check (`tools/ingame.mjs`, real BattleView on the dev server, state set up as mapScreen does):
`ingame/siege-french-walls1.jpg`, `ingame/siege-french-walls2.jpg`,
`ingame/siege-haudenosaunee-walls1.jpg`, `ingame/siege-haudenosaunee-walls2.jpg`, and
`ingame/siege-french-walls2-fieldworks.jpg` (a fence dug at 9,3 mid-battle). Each frame has one
defender standing on a wall hex (8,1) and one attacker at the gap (7,3). There were no console
errors or failed requests during the renders. The only 404 is `/favicon.ico` on page load, which
main has too.

---

# Phase 1: style samples

## Where to look first

- `comparison/compare-fr.jpg`, `comparison/compare-hd.jpg`: each faction's walls 1 and walls 2 pieces,
  candidate A (edit of the existing art) against candidate B (MOSS, prompt only), at true game scale
  on a real battle render.
- `comparison/full-*.png`: the four recommended pieces in full 1600x900 frames.
- `comparison/candidates-sheet.jpg`: all eight raw cut-outs side by side, under the existing
  B-07/B-08 sprites they started from.
- `comparison/compare-existing-B07-B08.jpg`: the existing, never-used B-07/B-08 sprites dropped in
  unchanged, for reference.
- `comparison/rejected-attempts.jpg`, `comparison/rejected-layouts.jpg`: what didn't work.

## What the game does today

- `src/ui/mapScreen.ts` (town siege): `walls >= 2` gives works on `8,0 8,1 8,2 8,4 8,5 8,6`
  (row 3 left open as the entrance); `walls === 1` gives `8,1 8,3 8,5`. Backgrounds: B-04 (French
  town), B-05 (Haudenosaunee town). Defenders deploy in columns 9 and 10, attackers in 0 and 1.
- `src/render/battleView.ts`: every works hex gets `PROPS.fence` (B-06-07, a split-rail fence) at
  0.7 hex width. Works hexes are cover (half damage from fire) and stay passable, so units of either
  side can stand on them.
- Wall levels (src/data/buildings.json): French `palisade` (walls 1) -> `stone_rampart` (walls 2,
  "fieldstone walls with gun platforms"); Haudenosaunee `palisade` (walls 1) -> `fortified_palisade`
  (walls 2, "fighting platforms and a watch post").

## Geometry and layout

Battle canvas 1600x900, pointy-top hexes R = 64, hex width HW = 110.85, row step 96, Y0 = 222.
Unit sprites are 118 px tall, anchored bottom-centre at hex centre + 40 px.

Column 8 zig-zags (odd rows sit HW/2 further right), so wall pieces placed at each hex centre come
out staggered. The layout that reads as a town wall (all comparison images use it):

- one wall piece per works hex, drawn as a short wall section running diagonally (near end lower
  left, far end upper right), the same 3/4 angle as the existing B-06-07 fence and B-07 pieces;
- every piece's ground-line midpoint on one straight vertical line, x = centre(8,0).x + HW/4 - 10,
  at y = hex centre + 30; that x lies inside every column-8 hex, so each piece still sits in its hex;
- wall height about 84 px on screen (units are 118), piece width 1.1 to 1.45 hex widths, so
  neighbouring pieces touch and the walls-2 line reads as one wall with a gap at the row-3 entrance;
- depth: zIndex = hex centre y + 39, just under a unit standing on the same hex (+40), so a
  defender on a wall hex stands at the wall and pieces further down the screen overlap it correctly.

`game/` holds each piece cropped and scaled to 2x its on-screen size, and `game/pieces.json`
gives the Pixi anchor (ground-line midpoint) and on-screen width for each.

Rejected layouts (`comparison/rejected-layouts.jpg`): a zig-zag of steep half-walls through the hex
centres (thin, reads as a fence line), walls along the hexes' left edges (needs end-on pieces that
the image models can't draw), and one piece per hex centre without the straight line (staggered,
reads as loose barricades rather than a wall).

## Approach comparison

1. **Prompt-only, standard style**: wrong look. Chunky, toy-like pixel art, flat-cut posts, and the
   "maple reds" palette words turn into maple leaves stuck on the wall (R1, R4).
2. **Prompt-only, MOSS**: good painterly pixel-art quality and close to the game, but a bit finer
   and more saturated than the existing sprites, ignores "short section" (needs cropping), and adds
   autumn leaves and grass strips that need an edit pass. Best result: the Haudenosaunee fortified
   double palisade (B), which reads as a fortification better than anything else.
3. **Edit from the existing B-07/B-08 sprites** (sprite pasted on parchment, Qwen edit turns it to
   the diagonal 3/4 angle): matches the existing look most closely, since B-07/B-08 came out of the
   same pipeline and references as all the shipped art. The model only manages a shallow diagonal
   (about 30 to 35 degrees). It can't do a steep or end-on wall: it goes top-down (R2) or into
   strong perspective (R3, R6). That's why the layout above uses diagonal pieces.
4. **Warp then edit** (shear the existing sprite into a steep angle in PIL, then ask the edit model
   to clean it up): it keeps the angle but the result looks like a slab, and the pixels get coarser (R5).

**Finding:** the existing B-07-01 (palisade) and B-07-04 (rampart) are already drawn on that diagonal
and work almost as they are (`compare-existing-B07-B08.jpg`). The B-08 pieces are face-on and
look flat and low in the line, so the Haudenosaunee pieces need the re-angled versions.

**Recommendation:** edit from existing art for three pieces (French palisade, French rampart,
Haudenosaunee palisade) and MOSS for the Haudenosaunee fortified palisade:

| Piece | Pick | Alternative |
|---|---|---|
| French walls 1, Palisade | fr-l1-palisade-A-edit | fr-l1-palisade-B-moss |
| French walls 2, Stone Rampart | fr-l2-rampart-A-edit | fr-l2-rampart-B-moss (more saturated, grass tufts) |
| Haudenosaunee walls 1, Palisade | hd-l1-palisade-A-edit | hd-l1-palisade-B-moss (lashed posts, uneven tips, looks less like the French one) |
| Haudenosaunee walls 2, Fortified Palisade | hd-l2-fortified-B-moss | hd-l2-fortified-A-edit (platform and ladder on the attacker side, busy when repeated) |

## Locked wording

Edit instruction (re-angle an existing sprite; input = sprite centred on a 1024x1024 flat #F0E2C0
square, `inputs/*-on-parchment.png`):

> Turn this same short {palisade wall section | fieldstone rampart block} about 35 degrees, so that
> it runs diagonally: its left end is lower and nearer, at the lower left, and its right end is
> higher and further away, at the upper right. Keep it the same length and height, with both ends
> the same size (no perspective, parallel edges). {The logs stay upright and vertical with their
> sharpened pointed tips, and we see the outer face of the logs. | We see its sunlit outer stone face
> and the earth walkway along its top.} Keep exactly the same muted weathered brown colours,
> pixel-art style, {log | stone} texture, dark outlines and flat parchment background. Only this one
> {wall section | wall block}, nothing else.

MOSS prompt (four blocks, adapted from art/prompts.json B-06/B-07; the camera block is the game's
"3/4 overhead, about 45 degrees", not the isometric block from the rules file, and "maple reds" is
dropped from the palette with "No leaves" added):

```
A short straight section of {subject} for a turn-based hex battle: {materials}. The section is short,
about one and a half times as long as it is tall, and runs diagonally: its left end is nearer, at the
lower left, and its right end further away, at the upper right, with parallel edges and no
perspective. We see {the outer face}.
Camera: a 3/4 overhead view looking down at about 45 degrees, the same angle for every asset in the game.
Art style: hand-crafted pixel-art illustration with crisp visible pixels and painterly shading, clean
dark outlines, a warm autumn palette (ambers, golden yellows, deep pine greens, warm earth browns).
Soft daylight from the upper left, with shadows falling to the lower right. The setting is
historically grounded northeastern North America around the year 1700, with no fantasy elements. No
leaves, no text, letters, numbers, logos, watermarks, UI elements, frames or borders.
Background: one flat, even parchment colour (#F0E2C0) with no texture, gradient or vignette. Give the
object only a soft contact shadow directly beneath it. Leave generous empty space around it.
```

## Accepted candidates (every Studio call recorded; files in C:\Users\torey\Pictures\Osprey Studio)

| Candidate | Style | Seed | Input / prompt | Studio file |
|---|---|---|---|---|
| fr-l1-palisade-A-edit | edit | 1447930542 | input B-07-01 on parchment. "Redraw this same palisade wall section seen at a steep angle from its left end, so that it recedes into the distance: the near end of the wall is large at the lower left of the picture and the wall runs back towards the upper right, getting narrower. The logs stay upright and vertical. The outer face of the logs faces the viewer on the left. Keep exactly the same pixel-art style, colours, log texture, dark outlines and flat parchment background." (a small stray copy at the top right is dropped by the cut-out's component filter) | 20261206-101340_edit_rc-siege-palisade-edit-2_s1447930542.png |
| fr-l2-rampart-A-edit | edit | 1447930542 | input B-07-04 on parchment, the locked edit instruction (rampart wording) | 20261206-102028_edit_rc-siege-fr-rampart-edit-2_s1447930542.png |
| hd-l1-palisade-A-edit | edit | 995481149 | input B-08-01 on parchment, the locked edit instruction (palisade wording) | 20261206-102147_edit_rc-siege-hd-palisade-edit-2_s995481149.png |
| hd-l2-fortified-A-edit | edit | 995481149 | input B-08-04 on parchment, the locked edit instruction plus "the raised platform with its railing and ladder stands behind the wall at the right end, its top showing above the posts" (the model still put the ladder in front) | 20261206-102226_edit_rc-siege-hd-fortified-edit-1_s995481149.png |
| fr-l1-palisade-B-moss | moss | 314536846 | subject: "a French colonial log palisade around 1700 ... one row of upright sharpened logs of weathered brown timber, pinned to two heavy squared horizontal rails, standing on a strip of trampled earth with a few tufts of grass" | 20261206-103335_moss_rc-siege-fr-palisade-moss-1_s314536846.png |
| fr-l2-rampart-B-moss | moss | 314536846 | subject: "a fieldstone rampart wall from a French colonial fort around 1700 ... rough grey and tan fieldstones with dark mortar lines, a capstone parapet along the outer edge with one squared cannon embrasure, and a packed earth gun walk along the top" | 20261206-102920_moss_rc-siege-fr-rampart-moss-2_s314536846.png |
| hd-l1-palisade-B-moss | moss | 1019254447 | subject: "a Haudenosaunee village palisade around 1700 ... one row of tall upright sharpened logs of weathered grey-brown timber, lashed with bark rope to two horizontal poles" | 20261206-103129_moss_rc-siege-hd-palisade-moss-1_s1019254447.png |
| hd-l2-fortified-B-moss | moss, then edit | 1019254447, then edit 1554482143 | subject: "a Haudenosaunee village palisade around 1700 ... two close rows of tall upright sharpened logs of weathered grey-brown timber, lashed with bark rope to horizontal poles, with a raised wooden fighting walkway behind the posts whose pole railing shows just above the pointed tips". Cleanup edit: "Remove the strip of yellow grass and orange flowers along the bottom of the palisade, and replace it with flat parchment background colour (#F0E2C0), leaving only a soft grey contact shadow under the posts. Keep the palisade itself exactly as it is." | 20261206-102713_moss_rc-siege-hd-fortified-moss-1_s1019254447.png, then 20261206-103811_edit_rc-siege-hd-fortified-moss-1-edit-1_s1554482143.png |

Cut-out: `tools/cutout.py` (the flood fill from cutout_rc.py, plus a 1-px alpha erode), tolerance 40
for edit outputs and 44 for MOSS; hd-l2-fortified-A-edit also clears enclosed parchment pockets
(tolerance 48); both hd-l2 pieces turn the leftover pale contact shadow into a translucent dark
shadow (`soften_shadow`). Crops that shorten long runs to one hex-sized piece are in `tools/compose.py` (`CROPS`).

## Rejected attempts (`comparison/rejected-attempts.jpg`)

| # | Style, seed | Try | Why rejected |
|---|---|---|---|
| R1 | standard 663461569 | prompt: palisade "runs straight away from the viewer ... tall narrow diagonal strip" | toy-like chunky pixels, maple leaves stuck on the posts |
| R2 | edit 983456794 | B-07-01: "turn it so it runs straight away from the viewer, bottom to top" | went fully top-down |
| R3 | edit 842877236 | B-07-01: "very steep angle, almost straight upward" | long perspective fence |
| R4 | standard 1916679632 | prompt: diagonal at 60 degrees, "No leaves" | 45-degree angle, flat-cut posts, chunky style |
| R5 | edit 1894402163 | warped B-07-04 (`inputs/B-07-04-warped.png`, `tools/warp.py` 0.45 0.55): "redraw crisply, keep shape and angle" | slab-like, coarse pixels |
| R6 | edit 1447930542 | B-07-04: "steep angle from its left end, recedes into the distance" | very long perspective wall |
| R7 | edit 1447930542 | B-08-01: locked instruction without "pointed tips" | flat-cut posts, too orange |
| R8 | edit 995481149 | edit of hd-l1-palisade-A: "add a second row of posts and a raised walkway with railing" | floating railing, blotchy background |
| R9 | moss 314536846 | rampart prompt with the full game palette ("maple reds") | maple leaves on the walk, planter-box look |
| R10 | moss 1019254447 | (accepted after cleanup) | golden grass strip at the base glowed at game scale; fixed by one edit |

## Pieces phase 2 needs

Minimum (one per faction per wall level, used for every works hex in a siege):

1. French walls 1: palisade segment.
2. French walls 2: stone rampart segment.
3. Haudenosaunee walls 1: palisade segment.
4. Haudenosaunee walls 2: fortified palisade segment.

Nice to have, same recipe (edit of the existing sprite, or the MOSS template):

5. Entrance pieces for the row-3 gap at walls 2: French open gate (from B-07-03), Haudenosaunee
   offset entrance (from B-08-03). Drawn as decoration on the open hex, not as cover.
6. A second variant of each segment so long walls don't repeat exactly (e.g. rampart with
   embrasure from B-07-06 or fr-l2-rampart-B; palisade with a fighting platform).
7. Damaged versions (B-07-02, B-07-05, B-08-02, B-08-05 exist face-on) only if sieges ever get breaching.

Code changes in phase 2: `src/render/assets.ts` (new wall textures), `battleView.ts` (draw wall
pieces on works hexes in sieges instead of `PROPS.fence`, using the anchor and line placement
above), and a way for the view to know it's a siege and which faction and level the walls are (e.g. a
`walls` field on BattleState set in mapScreen.ts next to `bst.works`). Fieldworks dug during a
battle should keep the fence prop.

## Reproduce

1. `npx vite --port 5182` in the repo, then `node tools/shot.mjs <outdir>` from a folder with
   Playwright installed (renders the real BattleView for B-04/B-05 with and without units).
2. `python tools/collect.py` (copies the picks from the Studio folder to raw/ and cuts them out).
3. `python tools/compose.py <outdir>` (comparison images, game/ pieces, pieces.json).
