# Art pipeline (Mac Studio)

New art for Rivers & Crowns is made locally on the Mac Studio through the Osprey Studio MCP tool
`studio_image`. Nothing needs an API key, and nothing costs money per image. Since 2026-12-07 the main
model is **Qwen-Image 2.1** (the `game` style): it edits existing pictures, draws in the style of
reference pictures, and gives sprites a real transparent background. The MOSS route below is the
fallback, and the earlier OpenRouter route (`tools/gen_art.py`) is kept as the legacy path at the end.

## Licence: personal and non-commercial only

Qwen-Image 2.1 is under a research licence: it may be used for this game only while the game is
personal and non-commercial, and never for Data Osprey or client work. **Every asset made with it is
listed in `art/model-provenance.json`** (written by `tools/fit_sprite.py`, with each pass's prompt and
seed). Before any commercial release, every asset listed there must be redone with another model.

## Style decision: match the painterly look the game already has

The pipeline below was first worked out for an isometric pixel-art tile set. **Rivers & Crowns
does not switch to that style.** New art must sit next to the 84 existing cards without
standing out, so:

- The look is the one in `art/prompts.json` and the style anchor **S-01**: hand-crafted
  pixel-art *illustration* with painterly shading, clean dark outlines and the warm autumn
  palette. Check results by eye against S-01 (`art/incoming/S-01.webp`) and the references in
  `art/reference/` (R1 asset language, R2 hero screen, R3/R4 town screens, R5 adventure map).
- The camera is the game's **3/4 overhead view at about 45 degrees**, the same for every asset,
  not an isometric 2:1 diamond. Use the isometric framing only for something that really is an
  isometric tile.
- The `game` style can attach reference pictures, as the OpenRouter prompts did; prefer one tight
  crop of the closest existing asset (see below). Prompts without references (`moss`, a `game`
  draft) must say everything in words: take the style block from the matching card in
  `art/prompts.json` and adapt it per asset type (below).

## Studio basics

| Style | Use for | Time |
|---|---|---|
| `game`, `reference_mode: "edit"` | **Changing an existing picture** (the first choice): take things out, add or swap one thing | ~30 s |
| `game`, `reference_mode: "style"` | **A new asset** in the style of one existing asset | ~50 s |
| `game`, no references | Trying out a subject or a composition | ~15 s |
| `moss` | Fallback for new assets when `game` cannot get the look | ~60–80 s |
| `edit` | Qwen-Image-Edit (older): fallback edits | ~18–35 s |

Pass `transparent: true` with `game` for anything that goes on the map or in a battle: the result has a
real alpha channel, so there is no parchment to strip and no flood-fill cutout. The preview the tool
shows puts a purple wash behind transparent images; it is not in the file.

The Studio also has `standard`, `design`, `pixel` and `brand` styles. Don't use `pixel` (a harder
pixel-art look than the game's painterly one) or `brand` (the Data Osprey house style).

Every image is saved in `~/Pictures/Osprey Studio/` (on this PC
`C:\Users\torey\Pictures\Osprey Studio\`) as
`<yyyymmdd-hhmmss>_<style>_<name>_s<seed>.png`, with a `.json` sidecar holding the prompt,
style, seed, size, steps, time taken and, for edits, the source pictures. Pass a short `name` (for
example `rc-L-04-01-dry`) so the tools can find the file later.
Width and height go from 512 to 2048 px in steps of 64 (1024×1024 by default); edits keep
the proportions of their input at about 1 megapixel.

## Qwen-Image 2.1: what works (tested 2026-12-07)

**Fixing art we already have** is what it does best: it keeps everything it was not asked to change,
pixel for pixel in style, outlines and camera.

1. Put the sprite on flat parchment (`#F0E2C0`) as an RGB PNG and pass it as `image_paths[0]` with
   `reference_mode: "edit"` and `transparent: true`.
2. Say what to remove, what to paint in its place ("autumn grass, continuing the grassy edge"), and
   **name everything that must stay**. Example (the sawmill, second pass):
   ```
   Replace the saw trestle, the log on it and the saw blade with a neat stack of round logs, about as
   high as the bottom of the mill's windows. Remove the small wooden bench behind it. Keep the mill
   building, its roof and chimney, the stacked planks, the logs in front, the loose boards and the
   autumn trees exactly as they are, in the same pixel-art style and camera angle.
   ```
3. Look for what the removal left behind and fix it with a second pass on the result (put it on
   parchment again first). Seen so far: a palisade left open where a wharf had been; canoes hanging off
   the edge of the ground; a bare dirt patch where a stream was (add something: a lean-to, a fire ring);
   an earth bank where a pond was.
4. A second pass may also take away things it was told to keep (the Wabanaki town lost all its canoes
   when asked to remove two). Compare with the original before accepting.
5. Put it in the game with `tools/fit_sprite.py` (below): it keeps the old sprite's canvas, so the
   object keeps its place and size on the map.

**New assets:** `reference_mode: "style"` with **one tight crop of the closest existing asset** as the
only reference (for a building, crop one building out of its source sheet in `art/incoming/`). Say
"Image 1 is the style guide", what to copy (crisp pixel-art, clean dark outlines, painterly shading,
the 3/4 camera) and what not to copy (its subject, its ground, its water). Expect to fix one or two
things with an edit pass: in the test, a canoe came out as a white blob and a grass patch appeared
that the prompt had ruled out.
- Don't pass whole sheets of many objects as references: with three sheets the result came out small,
  fuzzy and unreadable, and took twice as long.
- Text alone (no references) drifts from the look: gritty texture, no clean outlines, odd patches of
  colour. Use it only to try out a subject.

**Map paintings:** an edit can take every tree off a piece of the map and keep the rivers, paths and
rocks exactly where they were. That is the way into the Phase 4 canopy layer (a ground-only painting,
plus the crowns as the difference). It works at about 1 megapixel, so the 2528×1696 painting needs
about four overlapping pieces with invisible joins, and dense woods came back as a flat dark square
that needs a better prompt or a touch-up.

### Units: one sheet per unit, repainted, then single changes (all 33 done 2026-12-07)

A unit's four poses are repainted together, so the men stay the same men. `tools/unit_sheet.py` does the
bookkeeping:

```bash
python tools/unit_sheet.py build U-FR-03 --out <folder>    # 2x2 sheet of the current poses on parchment
# studio_image: style game, reference_mode edit, transparent true, image_paths [the sheet], the repaint prompt
python tools/unit_sheet.py cut U-FR-03 rc-U-FR-03-repaint --note "Qwen repaint pass"
python tools/unit_sheet.py preview U-FR-03 --out <folder> # magenta, full size and game size: open it
python tools/unit_sheet.py holes U-FR-03                  # see-through holes inside the silhouette
```
The repaint prompt:
```
Repaint this sprite sheet of one battle unit exactly as it is: the same figures, faces, clothes, colours,
weapons, poses, positions and sizes, in crisp pixel-art with clean dark outlines and painterly shading. Remove
the shadows under the figures: no shadow and no ground at all. Where the pale parchment background shows through
between legs, under arms, inside the clothing or under bodies, paint what should be there instead.
```
- **Shadows:** ask for none. Qwen paints them as solid black discs; `cut` adds the same soft shadow under
  every pose in code.
- `cut` gives each piece to the cell its centre falls in (a flag or musket crossing a cell line stays whole)
  and scales all four poses so the ready pose keeps its old height on the board.
- A repaint closes cut-out holes and keeps the look, but **keeps every inconsistency** (a missing man, a
  changed hat). Fix those after it, one change per edit.
- **Faces at game size:** the repaint can thin a face to a single eye line, which looks blank at 118 px
  (U-HD-07's attack pose). Check every face in the game-size row of the preview; if one reads as blank,
  edit that cell alone: "Give the left warrior a clearly painted face: strong dark eyebrows, a visible
  dark eye, a defined nose and a set mouth … Keep everything else exactly as it is."
  A face hidden behind a musket or a raised arm also reads as blank: turn or lower the head so the face shows.
- **Four-pose check, man by man.** For each man, compare ready, attack, reload and defeated: face and facial
  hair, headgear and feathers, shirt, trousers and leggings, sash, weapon, and his height beside his comrade.
  Count the men in each pose. Look at a strip of the faces at full size and a row of the poses at game size.

**Single changes.** An instruction aimed at one figure in a whole sheet often does nothing, or changes the
wrong pose. Edit the one cell alone instead and paste it back:
```bash
python tools/unit_sheet.py crop U-FR-03 rc-U-FR-03-repaint 2 --out <folder>   # cell 2 (reload) on parchment
# studio_image on <folder>/U-FR-03-q2.png, transparent; to ADD a figure, give a cell that has him as picture 2
python tools/unit_sheet.py paste U-FR-03 rc-U-FR-03-repaint 2 rc-U-FR-03-q2fix --out <folder>
python tools/unit_sheet.py cut U-FR-03 <folder>/U-FR-03-patched.png --chain rc-U-FR-03-repaint rc-U-FR-03-q2fix --note "..."
```
- Cells are 0 ready, 1 attack, 2 reload, 3 defeated.
- **Adding a figure** works with a second picture: "In picture 1, add the drummer from picture 2 standing to
  the right of the flag-bearer, the same size … Keep the flag-bearer exactly as he is." Say what the new man
  is doing, or he copies picture 2's pose (a raised sword in a reload pose). The best picture 2 is a cell
  where he stands alone in a calm pose ("put the two men side by side … copy both men faithfully"); a man
  described only in words comes out younger and cleaner than in his other poses.
- **One change per edit, and name the man by place and dress** ("the kneeling man on the right in the red
  cap"). Two changes in one edit spread: feathers came off both archers, red leggings went on both.
- **Taking off facial hair often blanks the face.** Spell the features out: "dark eye and eyebrow, clearly
  drawn nose, closed mouth as a short dark line; no moustache, smooth skin".
- **Chaining edits:** never give a transparent output as picture 1 of the next edit. Put it on parchment
  first (alpha-composite onto `#F0E2C0`); `crop` output already is.
- `paste` resizes the edit to the cell and clears any small piece touching the cell's edge
  (`drop_edge_specks`): Qwen sometimes leaves a speck in a corner.
- **Sizes between poses:** if one man stands a head taller in one pose than in the others, scale him in
  the Studio image in code (about his feet), save it as a new file and paste that. Record the scale in the note.
- **Changes that apply to every figure** (plain wooden shields everywhere, tan leggings on everyone) can go
  to the whole sheet, but expect it to catch only some of them; finish the rest cell by cell.
- Qwen keeps what it was not asked to change, so a chain of single changes is fine: the usual two-pass
  limit is for MOSS and the older `edit`.

### Portraits: fill holes, repaint, trim

```bash
python tools/fill_holes.py public/assets/portraits/H-HD-03/H-HD-03-01.webp <folder>/H-HD-03-filled.png
# studio_image on the filled PNG, transparent, with the repaint prompt below
python tools/fit_sprite.py rc-H-HD-03-repaint public/assets/portraits/H-HD-03/H-HD-03-01.webp --trim --note "..."
```
```
Keep this painted character portrait exactly as it is: the same man, face, expression, hair, {his gear},
clothes, colours, pose and framing, as a smooth hand-painted illustration with soft painterly brushwork (not
pixel art). No background: nothing outside the figure.
```
- **Fill holes first.** Qwen paints a hole as part of the picture (a grey patch in a coat); `fill_holes.py`
  fills enclosed holes with the neighbouring colour and puts the result on grey.
- **"(not pixel art)"** is needed: without it portraits drift into pixel art.
- `--trim` crops to the figure and keeps its proportions at the old height. The game shows portraits with
  `object-fit: cover` in circles, so the canvas size does not matter.

The 2026-12-07 pass and what it left: [art/review-2026-12-07-units-portraits.md](../art/review-2026-12-07-units-portraits.md).

### `tools/fit_sprite.py`: into the game, with provenance

```bash
# an edited sprite, keeping the old sprite's canvas; --chain lists earlier passes, oldest first
python tools/fit_sprite.py rc-L-04-01-dry2 public/assets/sprites/L-04/L-04-01.webp \
    --chain rc-L-04-01-dry --note "stream and waterwheel replaced by a log stack"
# a new sprite: give its canvas size
python tools/fit_sprite.py rc-trading-post public/assets/sprites/L-13/L-13-01.webp --size 512x420
```
It takes a Studio file name fragment or a path, resizes with premultiplied alpha (no dark fringes),
writes the game WebP and a full-size copy in `art/cutouts/full/`, and records the passes in
`art/model-provenance.json`. Then run `python tools/map_masks.py` and `npm test`, and look at the
result in place with `tools/map_inplace.py`.

## Fallback: the MOSS route

Use this when `game` cannot get a new asset's look. MOSS paints the subject in a scene, so it needs an
edit to clear the scene and a cutout afterwards.

### The five stages

1. **Standard explore** (~8 s): check that the subject is understood and the composition
   works. Cheap, so try phrasings here.
2. **MOSS generate** (~60–80 s): the image you intend to keep.
3. **Edit cleanup** (~18–35 s): remove the environment and terrain MOSS adds and isolate the
   subject on flat parchment. This is a required stage, not error recovery.
4. **Cutout**: `tools/cutout.py` flood-fills the background away and writes a transparent PNG.
5. **Post-process**: resize to game size and save where the game loads it (see
   [Getting it into the game](#getting-it-into-the-game)).

## Prompt template: four blocks

```
{SUBJECT LINE: what this building / unit / object is}
{CAMERA / FRAMING BLOCK}
{STYLE BLOCK}
{BACKGROUND BLOCK}
```

### Subject

One or two concrete sentences: what it is, what it is built from, the few details that make it
read, and "stands alone". Proven subject lines (sawmill, mine, watchtower, fortified settlement,
units, resources) are in the user's `studio-iteration-rules.md`; costume and building detail for
1700 New France and the Haudenosaunee is in the card prompts in `art/prompts.json`. For people,
reuse the dress paragraphs from those prompts word for word so uniforms stay consistent.

### Camera / framing

For Rivers & Crowns (map objects, units, buildings, icons):

```
Camera: a 3/4 overhead view looking down at about 45 degrees, the same angle for every asset
in the game. Show one single {subject}, centred, about {N} map tiles wide, with nothing around it.
```

People and units face right, as in S-01 and the `U-*` cards. For a sprite sheet
say how many poses, in one row, evenly spaced, at the same scale, as the `U-*` cards do.

The isometric block from the original rules, only for genuine isometric tiles:

```
Camera: isometric, looking down at 30 degrees with the building turned 45 degrees,
so its ground footprint is a 2:1 diamond. Show one single building, centred,
standing on its own footprint of {N}x{N} map tiles, with nothing around it.
```

### Style

The game's style block, from `art/prompts.json`, minus the "attached references" wording and
the camera sentence (that now lives in the camera block):

```
Art style: hand-crafted pixel-art illustration with crisp visible pixels and painterly shading,
clean dark outlines, a warm autumn palette (maple reds, ambers, golden yellows, deep pine
greens, clear river blues, warm earth browns). Soft daylight from the upper left, with shadows
falling to the lower right. The setting is historically grounded northeastern North America
around the year 1700, with no fantasy elements. Do not include any text, letters, numbers,
logos, watermarks, UI elements, frames or borders.
```

Adapt it per asset type, the same way the cards in `art/prompts.json` do:

| Asset type | Change |
|---|---|
| Units, map objects, icons (`U-*`, `L-*`, `I-*`) | Use as is. |
| Terrain textures (`T-*`) | Top-down, orthographic, even soft light, no strong shadows; "Pixel-art illustration with painterly shading, in the R&C autumn palette"; seamless edges (then `tools/make_seamless.py`). |
| Battlefields, town screens (`B-*`, `TF-*`, `TH-*`) | Full scene, no background block; keep the 3/4 view and the palette sentence. |
| Hero portraits (`H-*`) | Half-length, three-quarter view, flat navy background instead of parchment (cut with `cut_sprites.py --tolerance 30`). |

### Background

```
Background: one flat, even parchment colour (#F0E2C0) with no texture, gradient or vignette.
Give the object only a soft contact shadow directly beneath it. Leave generous empty space
around it.
```

## Edit instructions

Standard buildings and objects:

```
Remove all the trees, ground terrain, fencing, and decorative elements around
the {building}. Keep only the {building} itself. Replace everything around it
with flat parchment background colour (#F0E2C0). Keep the {building} exactly as it is.
```

Waterfront buildings (port, fishing station, sawmill on a stream):

```
Remove all the trees and ground terrain around the {building}. Keep the dock,
{key elements}, and water directly under the dock. Replace the trees and land
edges with flat parchment background colour (#F0E2C0). Keep the {building}
structure exactly as it is.
```

Name what must survive (waterwheel, stacked lumber, tools): the edit model removes anything
not mentioned.

## New units: edit an existing sheet, don't generate from scratch

For a new unit's battle sprites, generating the sheet with MOSS gives the wrong look at game size (tried for the
Wabanaki on 2026-12-06): soft and painterly with no dark outlines, everything one brown, figures facing the
viewer, parchment patches under the feet. What works is `edit` with `image_path` set to the closest existing unit's
full source sheet (`art/incoming/<ID>.webp`), repainting only clothing, hair and gear:

```
Repaint only the clothing and hair of the figures as {people, date}. The man in front wears {outfit A}.
The man behind wears {outfit B}. Keep the faces, every pose, position, gun, the facing direction, the painterly
pixel-art shading, the level of detail, the dark outlines, the scale and the plain background exactly the same.
```

- Name two different outfits, in muted colours, or both men come out identical.
- The layout matches the source, so cut it like the source and reuse the source unit's pose numbers. The edit
  output is about 1248x832 (half the source), so `cut_sprites.py --scale 1.0` gives the source's pixel size.
- Re-roll when a figure's clothing changes between the poses used. Weapons that change shape (bows into spears)
  may keep the old stance: pick a source whose motion fits (an overhand club swing for a spear throw).
- The battle scales each unit by its ready sprite to 118 px tall, so a tall weapon in the ready pose shrinks the
  men. Check every unit at that size beside U-HD-03 and U-FR-03 before accepting it.
- Portraits are still made with MOSS ("soft painterly, gouache texture, not pixel art"), matching H-FR-01.
- Since 2026-12-07, use `game` edits (`reference_mode: "edit"`, `transparent: true`) in place of `edit`, then
  [repaint and fix the sheet](#units-one-sheet-per-unit-repainted-then-single-changes-all-33-done-2026-12-07)
  with `tools/unit_sheet.py`.

## Quality gate: accept, edit or re-roll

After every generation, check in this order:

| Check | Pass | Edit | Re-roll |
|---|---|---|---|
| Composition: single subject, centred, correct angle | Correct | — | Wrong angle, several subjects, cropped |
| Palette: warm autumn colours | Matches | — | Cold or grey, neon, wrong season |
| Style: painterly pixel-art illustration, clean dark outlines, matches S-01 | Consistent | — | Photorealistic, flat cartoon, 3D render |
| Ground / environment around the subject | — | Edit it away (expected with MOSS) | — |
| Stray elements: text, watermarks, borders | None | Edit if isolated | Re-roll if everywhere |
| Architecture and dress: plausible for 1700 | Correct | Edit broken details | Nonsensical |
| Scale for the tile grid | Correct | — | Wildly off |

- **MOSS always adds environment and terrain.** That is expected, not a prompt failure.
- **An edit fixes at most two issues.** With three or more wrong, re-roll.

### Sense check: read every image at full size before it goes in

Style checks are not enough. A painting can match the style and still show a man with a musket on his
shoulder and no hand on it. That one shipped (H-EN-03, fixed 2026-12-06): it was approved from a 300 px
contact sheet where only the style was judged. The rules:

- **Open every image at full size, one at a time,** before it is committed: each portrait on its own, each
  unit as a sheet of its four poses at about 340 px tall (one unit per image, so nothing is shrunk), plus a
  copy at game size. A contact sheet of many images, or an agent's report, is not a review.
- **Say what each hand is doing.** Write it down, hand by hand: "left hand grips the musket butt, right
  hand holds the strap". If you can't say what a hand holds, or a held thing has no hand, it fails.
- **Trace every prop end to end.** A musket, paddle, spear or sword is one whole object that is held,
  slung or worn: no floating stocks, no blade on one side of the head and shaft on the other, no second
  copy of a weapon, no bare blade hanging with no scabbard, no spearhead pointing into the ground.
  Leftover objects from the source sheet (a grenade on a pioneer) fail.
- **Count limbs and fingers;** check faces and feet.
- **Unit sheets: the same men in all four poses.** Same clothes, hats, sashes and gear in ready, attack,
  reload and defeated. A new man, a hat swap or a sash that appears in one pose fails, and so do a
  moustache that comes and goes, a shirt that turns white, and a face hidden behind a gun.
- **Cut-out:** look on a contrasting background (magenta) for holes, halos, cream fringes, pale patches
  between legs or spokes, and background left in enclosed gaps (between an arm and a body, between wheel
  spokes, between a gun and a neck).
- **Fits the board and the set:** faces the direction of play, reads at game size, and matches the
  faction's other art.
- **Map art in place:** run `python tools/map_inplace.py --out <folder>` (add `--factions west,east` for
  other towns) and open every sheet. Anything with water in it (boats, wheels, weirs, docks) must sit on the
  map's water; nothing may stand on tree crowns; no object may hide another; a town must suit the ground at
  its position. A sprite that carries its own patch of water or ground is a warning sign. Check every
  screenshot you take the same way, not only the thing you were testing.
- **Map checks that run themselves:** after changing a map painting or any map sprite, run
  `python tools/map_masks.py --overlay <file>` (look at the overlay: yellow ground, red treetops, blue water,
  grey rock) and then `npm test`. `tests/mapPlacement.test.ts` fails when sprite water lands on dry ground, an
  object stands in the river, one object hides another, a town site doesn't suit a faction's town, or a walkable
  tile is painted as river. Tree crowns are a layer of their own (below), so an object never needs a clearing
  cut under it. A test passing is not a review: still look.
- **Agents report against this list,** one line per image, and the coordinator checks each line by
  opening the image, not by trusting the line.

## Seeds

- **Keep the seed** when changing only the prompt wording, so you see the effect of the words.
- **Drop the seed** (random) when re-rolling for a fresh composition.
- **Record the seed of every accepted image** (MOSS and edit), for example in the picks file or
  next to the card. The sidecar `.json` has it too, but the sidecar does not travel with the repo.

## Iteration budget

- At most **3 MOSS attempts** per subject before rethinking the prompt.
- At most **2 edit passes** on any one image.
- If 3 MOSS runs plus edits still fail, do 2–3 `standard` rolls to find better phrasing first.

Batch work: pick 2 test subjects and iterate until both pass the gate, lock the template, run
the rest with it, gate each one (edit or re-roll failures), then cut and post-process the
accepted set together.

## Cutout: `tools/cutout.py`

Needs Pillow and numpy. Removes the background by flood fill from the image border, so pale
areas inside the subject (a white sail, a face) stay.

| Parameter | Default | Notes |
|---|---|---|
| `--tol` | 44 | Summed RGB difference counted as background. ~44 for `moss` and `edit` images, ~28 for `standard`. |
| `--keep` | 0.30 | Keep separate pieces at least this fraction of the largest; drops specks. `0` keeps all. |
| `--bg` | border median | Background colour as hex (`F0E2C0`) when the border is not the parchment, e.g. the subject touches the edge. |
| `--tiles` / `--width` | 1 tile | Game-size output width: 128 px per tile, or an exact pixel width. |
| `--out` | `art/cutouts` | Writes `<out>/full/` (source size) and `<out>/game/` (resized). `--out-full`, `--out-game`, `--no-game` override. |
| `--name` | from file name | Output name for a single input; otherwise the Studio name (`rc-sawmill-edit-1`). |
| `--format` | png | `webp` writes WebP (quality 90) like the game's assets. |

```bash
# one image, 2 tiles wide, named
python tools/cutout.py "C:/Users/torey/Pictures/Osprey Studio/*rc-sawmill-edit-1*.png" --tiles 2 --name sawmill

# several standard-style images at once (quote globs: Windows shells don't expand them)
python tools/cutout.py "shots/*.png" --tol 28 --width 96

# batch from a picks file: {"id": ["file-name fragment", tiles, tol]} or
# {"id": {"match": ..., "tiles": ..., "tol": ..., "keep": ..., "bg": ..., "width": ...}}
python tools/cutout.py --picks tools/cutout_picks.example.json
```

`--picks` takes the first PNG in `--src` (default `~/Pictures/Osprey Studio`) whose name
contains the fragment, exactly like the original `cutout_rc.py`.
`tools/cutout_picks.example.json` is that script's list of 18 accepted images. On all 18 plus a
`standard` image the tool gives pixel-identical output to the original.

## Getting it into the game

The map draws each object `48 px × SIZE` wide at normal zoom (`TILE` in `src/sim/world.ts`,
`SIZE` in `src/render/mapView.ts`: town 6.6, mine 2.2, tower 2.0, guard 1.8, hero 1.7 tiles)
and lets the player zoom in, so the 128 px-per-tile output is a reasonable game size for map
objects. Map sprites load from `public/assets/sprites/<ID>/<ID>-NN.webp` (named in
`src/data/world.json` as `"sprite": "L-01/L-01-01"`), so for the game:

```bash
python tools/cutout.py "<studio png>" --tiles 2.2 --name L-09-01 --format webp \
    --out-game public/assets/sprites/L-09 --out-full art/cutouts/full
```

The other cutting tools still apply where the source is not a single object on parchment:

- **Sprite sheets** (several poses or objects on one image, e.g. a unit's four poses):
  `python tools/cut_sprites.py SHEET public/assets/sprites/<ID>` finds each object, numbers
  them left to right, softens painted shadows and saves at half size (`--scale`). Needs scipy.
- **Town screens**: paint the town fully built, then `edit` it into the empty version and each
  upgrade, add them to `art/towns/<faction>.json`, and run
  `python tools/town_layers.py art/towns/french.json` for the base plus one layer per building.
  Where the editor won't empty the town cleanly, `tools/town_fill.py` fills hand-drawn building outlines
  with grass copied from the painting. That fill reads as a flat lawn, so repaint it afterwards: cut the
  base into 1024 px pieces at x 0/448/896 and y 0/64, `edit` each (game style, seed 11, "repaint the flat
  grass as a rich autumn meadow ... keep the plots, people, paths and water exactly the same"), put them
  in a folder as `x0-y0.png` ... `x896-y64.png` and run `python tools/town_meadow.py english <folder> --tone 1`.
  It changes the base only inside the outlines, so every layer still joins it; `--tone` keeps the
  original's broad shading when the repaint stands out as patches next to untouched grass (English 1,
  Wabanaki 0). The pieces are kept in `art/towns/meadow/<faction>/`, so a rerun needs no folder.
- **Tree canopy on a map painting**: the map is drawn as a ground painting with no trees, plus the tree
  crowns cut into half-tile pieces that are drawn in row order with heroes and objects, and fade where a
  hero or a clickable object is under them. `python tools/map_canopy.py pieces L-10 --out <folder>` cuts the
  painting into overlapping 1024 px pieces; `edit` each one (game style, seed 11, "remove every tree ... paint
  the forest floor that was under them ... keep the paths, water, rocks and open grass exactly as they are"),
  name them `<map>-p<i>` and run `python tools/map_canopy.py build L-10` (`--pick i=fragment` chooses among
  several edits of a piece). It writes `scenes/<map>-ground.webp`, `scenes/<map>-crowns.webp` (an atlas) and
  `src/data/canopy.json`, and checks that ground plus crowns rebuild the painting. Then rerun
  `tools/map_masks.py` (treetops now come from the crown mask) and look at `map_canopy.py preview`.
- **Winter versions** of a map: `python tools/map_winter.py pieces L-10 --out <folder>` cuts the painting (`-h<i>`)
  and its treeless ground (`-g<i>`) into pieces; `edit` each into winter (game style, the prompts are in
  `art/model-provenance.json`), name them `rc-winter-<map>-h<i>` / `-g<i>`, then `python tools/map_winter.py build L-10`.
  It matches the pieces' brightness on the snow, freezes the fords, and cuts the crowns exactly where the autumn ones
  were cut. Seed 12 gave cleaner snow than seed 11 (teal, speckled) on most ground pieces. A battlefield is one edit:
  `python tools/map_winter.py field B-01`. Sprites need no winter art: `src/render/snow.ts` puts snow on them.
- **Town water**: `tools/town_water.py` evens out the English bay (a Studio repaint's ripples over one smooth colour).
  Run it once, after `town_meadow.py english`.
- **Siege walls** are drawn by code, not the image model: `art/incoming/siege-walls/v5/tools` (French,
  Haudenosaunee) and `v6/tools/make_walls_v6.py` (English, Wabanaki) render row slices into
  `public/assets/sprites/B-10/`. Run from its folder with an output folder and `--sheet`, look at the sheet,
  and copy only the kinds you changed. The English level-2 wall is the Star Fort's grey fieldstone and turf.
- **Textures**: `python tools/make_seamless.py SRC public/assets/textures/<ID>.webp`.
- **Scenes** (battlefields, key art): just resize to 1920 px wide as WebP.

## Legacy: OpenRouter (Nano Banana)

The original 84 cards were made with Google's Nano Banana through OpenRouter, about $0.06 an
image. The scripts still work if you set `OPENROUTER_API_KEY`:
`python3 tools/gen_art.py <IDs> --budget <usd>` saves `art/incoming/<ID>.webp` with the card's
references attached, and `python3 tools/cut_all.py <IDs>` routes each card to the right cutter
by its `background`. Spend is logged in `art/incoming/_spend.json`. Use this path when an asset
must match a reference image exactly (it can attach S-01 and R1–R5), and the Studio for
everything else.
