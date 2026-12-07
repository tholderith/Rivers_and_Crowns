# Art pipeline (Mac Studio)

New art for Rivers & Crowns is generated locally on the Mac Studio through the Osprey Studio
MCP tool `studio_image`. Nothing needs an API key, and nothing costs money per image. The
earlier OpenRouter workflow (`tools/gen_art.py`, `tools/cut_all.py`, spend logged in
`art/incoming/_spend.json`) still works and is kept as the legacy path; see the end of this page.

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
- `studio_image` cannot attach the reference images the OpenRouter prompts used ("matches the
  attached references"), so the style block has to say everything in words. Take it from the
  matching card in `art/prompts.json` and adapt it per asset type (below).

## Studio basics

| Style | Use for | Time |
|---|---|---|
| `standard` | Quick composition and subject checks before MOSS | ~8 s |
| `moss` | The real generation: closest to the R&C painterly look | ~60–80 s |
| `edit` | Targeted removal or fix on a generated image (`image_path` = the source) | ~18–35 s |
| `design` | Assets that need precise lettering (untested for R&C; not every Studio build offers it) | ~20 s |

The Studio also has `pixel` and `brand` styles. Don't use them for R&C: `pixel` gives a harder
pixel-art look than the game's painterly one, and `brand` is the Data Osprey house style.

Every image is saved in `~/Pictures/Osprey Studio/` (on this PC
`C:\Users\torey\Pictures\Osprey Studio\`) as
`<yyyymmdd-hhmmss>_<style>_<name>_s<seed>.png`, with a `.json` sidecar holding the prompt,
style, seed, size, steps, time taken and, for edits, `edited_from` (the source image). Pass a
short `name` (for example `rc-sawmill-moss-1`) so the cutout picks can find the file later.
Width and height go from 512 to 2048 px in steps of 64 (1024×1024 by default); `edit` keeps
the proportions of its input.

## The five stages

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
  reload and defeated. A new man, a hat swap or a sash that appears in one pose fails.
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
  tile is painted as river. Objects on treetops get a clearing under them automatically
  (`tools/make_clearing.py` makes the three clearing sprites). A test passing is not a review: still look.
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
