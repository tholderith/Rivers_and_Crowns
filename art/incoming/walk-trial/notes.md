# Walk-cycle trial (Osprey Studio), 2026-12-06

Trial of the rebuilt walk-cycle tooling (`tools/walk_prepare.py`, `tools/walk_normalise.py`,
`tools/walk_preview.py`, procedure in `tools/walk_README.md`). Nothing here is in the game:
`public/assets` is unchanged.

**Which hero lacks a walk cycle?** None, in fact: all six heroes have frames.
`hd-pathfinder` has a full six; `fr-jb`, `hd-captain` and `hd-clanmother` have only five
(no `frame-6.webp`). So the trial ran on `hd-pathfinder` (as asked) and on `fr-jb` (one of the
five-frame heroes, which this would bring to six). Both compare like for like with existing frames.

## Files

| File | What |
|---|---|
| `hd-pathfinder-compare.jpg`, `fr-jb-compare.jpg` | Idle sprite + existing frames (top row) vs new frames (row 2). The pathfinder sheet has a third row: the OLD 4:1 Nano Banana sheet re-cut with the new `walk_normalise.py`, as a check that the script reproduces the old frames' size and placement. |
| `hd-pathfinder-walk.webp`, `fr-jb-walk.webp` | Animated, at game speed (95 ms/frame) and game scaling, existing and new side by side. |
| `walk-compare.gif` | Both heroes, existing and new, in one animation. |
| `<hero>/canvas.png` | The Studio input made by `walk_prepare.py`. |
| `<hero>/prompts.json` | The six edit instructions with the accepted seed and output of each frame. |
| `<hero>/raw/pose-1..6.webp` | The accepted Studio outputs (WebP q95 of the PNGs). |
| `<hero>/frames/frame-1..6.webp` | Normalised frames, drop-in format for `public/assets/sprites/hero-walk-<hero>/`. |
| `hd-pathfinder/oldsheet-check/` | `art/incoming/walk-sheet-hd-pathfinder.webp` re-cut by `walk_normalise.py`. |

## Method

Style `edit` (Qwen-Image-Edit 2511, 4 steps, ~19-38 s a call), input = `canvas.png` (idle map
sprite ×3, nearest-neighbour, centred on flat #F0E2C0), output 928×1136 (pathfinder) /
928×1120 (jb). One edit per frame; frames 1-3 and 4-6 use the same three instructions with
different random seeds. No `standard` or `moss` generation was used: the existing idle sprite
is the start, so faces, clothes and palette are the game's own painting.

### Accepted: hd-pathfinder

Frame instructions (frame 4 = frame 1's text, 5 = 2's, 6 = 3's):

- **Long stride (frames 1, 4):** "Change the pose of the legs of the man in front (the young
  pathfinder in the blue coat with the paddle): his legs are now wide apart in a long stride: the
  front foot is far forward to the right with the heel down and the toes up, and the back foot is
  far behind with the heel raised and only the toes touching the ground. The man behind him keeps
  the legs as they are. Keep their leggings and moccasins the same. Keep everything else exactly
  the same: faces, clothing, colours, paddle, musket, size and position, the painterly pixel-art
  style with crisp pixels and clean dark outlines, a soft dark shadow under the feet and the plain
  flat parchment background (#F0E2C0)."
- **Short step (frames 2, 5):** same, with the pose sentence "his feet are now only a short step
  apart instead of a long stride: the front foot is flat on the ground with the knee slightly bent
  to take the weight, and the back foot is pushing off with the heel raised high."
- **Feet together / passing (frames 3, 6):** same, with "his feet are now close together under
  his body instead of apart; his front leg stands straight with the foot flat on the ground, and
  his back foot is lifted off the ground with the knee bent, passing beside the standing leg."

| Frame | Seed | Studio file |
|---|---|---|
| 1 | 808856533 | 20261206-102542_edit_walk-hd-pathfinder-f1_s808856533.png |
| 2 | 449850915 | 20261206-102749_edit_walk-hd-pathfinder-f2_s449850915.png |
| 3 | 917646526 | 20261206-102957_edit_walk-hd-pathfinder-f3_s917646526.png (seed kept from the v2-f3 test below) |
| 4 | 372528690 | 20261206-103205_edit_walk-hd-pathfinder-f4_s372528690.png |
| 5 | 1879574115 | 20261206-103411_edit_walk-hd-pathfinder-f5_s1879574115.png |
| 6 | 2025462846 | 20261206-103431_edit_walk-hd-pathfinder-f6_s2025462846.png |

Normalised: one scale 0.316, canvas 291×298 (existing: 258×291).

### Accepted: fr-jb

Same three instructions with the hero's names: "the man in front (the voyageur in the darker
blue capote with the paddle)", "The voyageur behind him keeps the legs as they are.", "Keep their
trousers and leather boots the same.", "... colours, paddle, packs and red tuques, size and
position, ...". Exact texts in `fr-jb/prompts.json`.

| Frame | Seed | Studio file |
|---|---|---|
| 1 | 363864543 | 20261206-103841_edit_walk-fr-jb-f1_s363864543.png |
| 2 | 915184716 | 20261206-103900_edit_walk-fr-jb-f2_s915184716.png |
| 3 | 1149492124 | 20261206-103919_edit_walk-fr-jb-f3_s1149492124.png |
| 4 | 1251779744 | 20261206-103949_edit_walk-fr-jb-f4_s1251779744.png |
| 5 | 2002587382 | 20261206-104008_edit_walk-fr-jb-f5_s2002587382.png |
| 6 | 643890712 | 20261206-104227_edit_walk-fr-jb-f6-r2_s643890712.png |

Normalised: one scale 0.347, canvas 285×316 (existing: 254×299, five frames).

### Rejected attempts (all hd-pathfinder, all style `edit`)

| Studio file (seed) | Instruction, in brief | Why rejected |
|---|---|---|
| f1-a (1994129174) | First template: full description of both men, "every figure walks in step", "the right foot is planted forward ... left leg stretched behind" | Usable stride, but companion static; template changed later |
| f4-a (1490696420) | Same, left foot forward | Same picture as f1-a: left/right ignored |
| strip-a (222650780) | 4:1 canvas of six idle copies (2048×512), one edit with a numbered pose per copy | Copies 3 and 6 lost the pathfinder (companion alone), most legs alike, stray specks: strip layout dropped |
| f4-b (1490696420) | "the far leg steps forward ... the near leg stretched back" | Leggings of both men turned red |
| f3-b (43046299) | Passing pose, near/far wording | Lead unchanged; companion jumps |
| f3-c (353057064), f2-c (1445636038) | "Two men walking ... Redraw only their legs ... both men in step" | Lead unchanged, companion changed |
| f3-blank (214881781) | Canvas with the legs erased below 72% of the figure; "complete both figures by drawing their lower legs ... passing moment" | Still a stride; garters exaggerated, companion's leggings recoloured tan |
| f3-d (240527425) | "Change the pose of the legs of the man in front (...): his feet are now close together ... The man behind him does the same." | First time the lead moved; but the companion got a floating extra moccasin |
| p1-e (1649812030), p3-e (1640975539), p3-f (258290247) | Lead named, but after a long first sentence describing the whole picture | Stride fine; passing pose came back unchanged or went to the companion |
| p3-g (240527425) | f3-d's short wording, "The man behind him keeps his legs as they are." | Worked (feet together): became the template |
| v1-f1 (686434424), v1-f2 (820283150), v1-f3 (1354109911) | Locked poses but still with the long preamble | f3 unchanged: preamble removed |
| v2-f3 (917646526), v2-f3b (999830883) | Short template, passing | Both worked; v2-f3's seed reused for frame 3 with the final wording; v2-f3b's knee lift too high |
| f1-p2 (2033648134) | Second pass on frame 1: move the companion's legs too | No change |
| f1-p2b (197126683) | Second pass, companion named by shirt and musket | Companion moved, but the lead's legs were put back together: second pass dropped |
| fr-jb f6 (2097144100) | Frame 6 of fr-jb | Lead's shadow painted solid black (cannot be softened): re-rolled |

Studio calls in total: 26 for hd-pathfinder (6 accepted), 7 for fr-jb (6 accepted).

## How close is it?

- **Look:** very close. Heads, clothes, paddle, musket and colours are the idle sprite's own
  pixels redrawn by the edit model, so they match the existing frames better than the old
  Nano Banana frames matched their idle sprite. The new legs are drawn in the same pixel-art
  manner; at 100% they are slightly softer (fewer hard pixel edges) than the old art, which is
  invisible at map size.
- **Motion:** the lead figure has a clearer stride than the old frames (long stride → short step
  → feet together), and the upper body stays put (upper-body centre varies ±0.4 px across the
  six frames, against ±2 px in the old ones). The head dips a little on the long stride, which
  reads as a natural bob.
- **Weak points:**
  - The companion mostly keeps his idle legs (in fr-jb he moves in two frames by chance). The
    model would not move both figures reliably in one edit, and a second edit undid the lead.
    At map size the lead carries the motion, but side by side with the old frames, where both
    men step, it is noticeable.
  - The "passing" frames are often plain feet-together standing rather than one foot lifted.
  - Frames 4-6 repeat 1-3 rather than being the mirrored step; in the 3/4 view this is hard to
    see, but the cycle is a little less rich than a true two-step cycle.
  - The new canvases have a little more headroom (because the stride frames are shorter than the
    feet-together frames), and the game draws the whole canvas at 95% of the idle height, so the
    walking figure comes out about 2-3% smaller on screen than with the old frames. `--size`
    can compensate (e.g. 1.07).
  - Not yet checked in the running game (only in the preview, which copies the game's scaling).
