# Walk cycles: how to make them

For heroes on foot. Mounted heroes gallop in five views instead: see [ride_README.md](ride_README.md).

A hero's walk cycle is six frames (three heroes have five), kept in `art/walk/<heroId>/frame-1..6.webp`.
`tools/walk_pack.py` puts them side by side in `public/assets/sprites/heroes/<heroId>-walk.webp`, which the game
plays at 95 ms a frame while the hero moves, and works out (in `src/data/walk.json`) the scale and anchor that
make the walking figure as tall as the standing one, with its foot and upper body in the same place. A hero
without a strip just bobs its idle sprite.

What the game expects of the frames (and what the scripts produce):

- RGBA WebP, all six the same size, roughly as big as the idle sprite (about 250-320 px each way).
- Facing right (the game mirrors them for walking left).
- The planted foot 4-5 px above the bottom edge, ground shadow half-transparent (the game anchors
  them by `walk.json`).
- The upper body at the same place relative to the image centre as on the idle sprite (both are
  anchored at the horizontal centre, so otherwise the hero jumps sideways when it starts walking).
- The standing sprite must look like the walk: if the edits turned the horse or moved the group, make the idle
  sprite from a standing pose edited the same way (`walk_pack.py --idle`, done for the two English riders and the
  Sagamore, 2026-12-15).

## The tools

| Script | Does |
|---|---|
| `tools/walk_prepare.py HERO` | Builds the Studio input: the idle sprite upscaled 3x (crisp pixels) on flat parchment `#F0E2C0` → `canvas.png`, and the six edit instructions → `prompts.json` |
| `tools/walk_normalise.py HERO POSE1..POSE6 --out DIR` | Cuts each pose out of its background, softens painted shadows, scales all six by one factor to the idle sprite's size, puts the planted feet on one baseline and the upper bodies on the idle sprite's centre line, pads them to one canvas, writes `frame-1..6.webp`. Also takes one old-style sheet of six instead of six files. |
| `tools/walk_preview.py HERO --row LABEL=DIR ... --sheet X.jpg --anim Y.webp` | Comparison sheet (idle sprite + frames per row, frame boxes and baseline drawn) and an animation at game speed and game scaling. |

All need Python 3.12 with Pillow, numpy and scipy. `walk_normalise.py` reuses
`background_mask` and `soften_shadows` from `tools/cut_sprites.py`.

## Procedure (Osprey Studio)

The English and Wabanaki cycles (2026-12-07) were made with the `game` style instead
(Qwen-Image 2.1, `reference_mode: "edit"`, `image_paths: [canvas.png]`, draft quality, about 28 s
a frame), which keeps faces and clothes closer than `edit` did and moved the lead's legs on the
first try for every foot hero. Horses sometimes lose a leg: count four hooves and re-roll, naming
"all four legs are visible" and each leg's place. Groups the edit spreads apart are cut as one with
`walk_normalise.py --join 60` (the default 10 keeps only the biggest figure). For a figure in a long
skirt, ask for the feet and the hem ("her feet are now ... under her skirt") instead of the legs.

The Studio's `edit` style (Qwen-Image-Edit) takes one input picture, not several references,
so the hero's own idle map figure is the input and each frame is one edit that changes only the
legs. Everything above the legs stays the game's own painting, so faces, clothes and palette
match the existing art.

1. **Prepare.**
   `python tools/walk_prepare.py hd-pathfinder` → `art/incoming/walk-trial/hd-pathfinder/canvas.png`
   and `prompts.json`. Use `--out art/incoming/walk-<heroId>` for real runs. It will not
   overwrite a `prompts.json` that already has seeds (writes `prompts.new.json`; `--force` to
   override). New heroes need an entry in `HEROES` at the top of the script: which figure leads
   (named by place and look, "the man in front (the ... with the paddle)"), what the rest of the
   group is called, the leg wear and the carried things.

2. **Generate six poses.** For each frame in `prompts.json` call
   `studio_image(style="edit", image_path=<canvas.png, absolute>, prompt=<frame prompt>,
   name="walk-<heroId>-f<N>")`, no seed (random). About 20 s each (up to 40 s when the Studio is
   busy). The output lands in `C:\Users\torey\Pictures\Osprey Studio\` as
   `<date>_edit_walk-<heroId>-f<N>_s<seed>.png`. Frames 1-3 and 4-6 use the same three poses
   (long stride, short step, feet together); different seeds give enough variety, and in the 3/4
   view the two contact poses look alike anyway.

3. **Check each pose** (accept / re-roll with a new random seed):
   - the lead figure's legs are actually in the asked pose (the commonest failure is no change);
   - leg colours unchanged, nothing recoloured, no extra feet or floating boots;
   - shadow is soft grey-brown, not solid black (a black shadow cannot be turned transparent);
   - figure not cropped, background plain.
   Record the accepted seed and file in `prompts.json`. Typical: 6-8 calls per hero.

4. **Keep the raw poses** in the repo next to the prompts, as WebP q95:
   `raw/pose-1..6.webp` (the PNGs are ~1 MB each).

5. **Normalise.**
   `python tools/walk_normalise.py hd-pathfinder raw/pose-1.webp ... raw/pose-6.webp --out frames`
   Options: `--size 1.045` (figure height relative to the idle sprite's; the default matches the
   existing frames), `--tolerance 38` (background colour distance).

6. **Review.**
   `python tools/walk_preview.py hd-pathfinder --row existing=art/walk/hd-pathfinder --row new=frames --sheet compare.jpg --anim walk.webp`
   Look at the sheet for size and baseline, and at the animation for sliding feet, popping
   colours and jitter.

7. **Ship** (after the user has seen the samples): copy `frames/frame-1..6.webp` to
   `art/walk/<heroId>/` and run `python tools/walk_pack.py`. No code change is needed.

## What did not work (so you do not try it again)

- **A 4:1 strip of six idle copies, edited once** with a per-copy pose list: the model turned two
  of the six into different people and gave most copies the same legs.
- **Left/right leg wording** ("the right foot forward"): ignored. **Near/far leg wording**: it
  recoloured the leggings red.
- **"Both men walk in step" / "every figure"**: it changes the easiest figure (usually the one
  behind) and leaves the lead's idle stride. Name the lead by place and look instead.
- **A long first sentence describing the whole picture** before the pose: the lead's legs often
  came back unchanged. Short instructions that start "Change the pose of the legs of ..." work.
- **Describing a stride the idle sprite already has**: unchanged output. Word poses as a change:
  "his feet are now close together under his body instead of apart".
- **Erasing the lower legs on the canvas** (and asking the model to complete the figures): it drew
  new legs, but restyled them (louder garters, recoloured leggings) and still in a stride.
- **A second edit pass to move the rest of the group**: either no change, or it moved the others
  and put the lead's legs back together. The companions mostly keep their idle legs; at map size
  the lead's legs carry the motion.

The earlier pipeline (Nano Banana via OpenRouter, `tools/gen_art.py`-style calls with the idle
sprite, portrait and style anchor as references, one 4:1 sheet per hero) is still usable with
`walk_normalise.py`: pass the sheet as the only input and it cuts the six figures out of it.
