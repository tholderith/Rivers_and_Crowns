# Heroes on foot: how their walk is made

A hero on foot leads a party of one or two others. The sheet has five views (side, three-quarter towards and away,
straight towards and away; the map mirrors the first three), each with a standing picture and six frames of a walk.
First made 2026-12-15 for all nine, 18 people, about 130 pictures at 28 s.

**Every person is drawn alone**, and `tools/foot_pack.py` puts the party together: so everybody's legs move, each out of
step with the others, and whoever is nearer to us is in front in every view. (The old strips edited the whole group at
once; only the leader's legs moved, in one view.) The Clan Mother walks with the Captain's two men.

1. Draw the pictures with the Studio (below; "game" style, so personal use only) in a work folder W.
2. `python tools/foot_pack.py collect [person ...] --masters W` copies the newest of each into `art/foot/<person>/` and
   records them in `art/model-provenance.json` (`--pick <person>-<set>=<part of a file name>` for another try).
3. `python tools/foot_pack.py build [hero ...] --preview DIR` writes `<hero>-walk.webp` and `src/data/walk.json`. Look at
   every sheet on magenta. `PARTY`, `PLACES` and `STEP` at the top of the script say who walks with whom, where and how
   far out of step.
4. `python tools/move_preview.py <hero> --out x.gif` shows it on the map at the game's speed. The map itself plays any
   hero in `walk.json` (`src/render/ride.ts`, `mapView.ts`).

Why it works: one man **three times in one picture**, all copies of one master, with a different leg position asked of
each. Everything but the legs stays pixel for pixel, and it is three times as quick. Things to know:
- Asking two different people in one picture for a small leg change moves only one of them. A big change (a turn, a
  full stride) works on two or three at once, so the five views are drawn as a line-up and cut apart.
- Going away, ask for an ordinary walk with both feet on the ground, or the stride comes out as a kick.
- Left and right legs can't be told apart from the side, so the two steps of a stride use the same three pictures.
- Leave the background parchment. The packer cuts it out, also between legs and under arms; people in clothes of that
  colour are listed in `PALE_LEGS` and `PALE_BODY` so their shirts are not eaten.

The wording, with W/<hero>.png the party's old group sprite on parchment `#F0E2C0`, 1344x768, about 650 px tall:

## Step 1: five line-up pictures per hero (one picture, all people apart)
STYLE = "in the same crisp pixel-art style with dark outlines. No ground, no shadow, plain background."
WHO = one sentence per person naming place (on the left / in the middle / on the right), clothes, what he carries. Always name sash, pack, bedroll, legging and headwear colours: views from behind drift otherwise.

1. `rc-foot-<hero>-se`, input W/<hero>.png (the game's present sprite):
 "Move the people apart so they stand side by side with wide empty gaps between them, and nobody overlaps: WHO, now completely visible. Everyone stands still, facing down and to the right, both legs straight and both feet flat on the ground. Keep their faces, hair, headwear, clothes, packs, leggings, footwear, what they carry and all colours exactly as they are, STYLE" and add "Remove the grey shadows."
   This accepted picture is SE, the input of 2 to 5.
2. `rc-foot-<hero>-e`, input SE:
 "Turn everyone to an exact side view, in full profile, walking to the right: each face, chest and feet point right and each pack is on the back, on the left. Everyone takes a long walking stride: one leg reaches far forward with the heel touching the ground, the other leg is stretched far back with only the toes on the ground, and the knees are apart. WHO. Keep them in the same places and the same height, with the same faces, headwear, clothes, packs, leggings, footwear and colours, STYLE"
3. `rc-foot-<hero>-ne`, input SE:
 "Show the same people from behind, walking away from us up and to the right: we see the back of each head, the pack on the back, the back of the coat or shirt and the heels of the feet. We do not see their faces. Everyone stands still with both legs straight and both feet flat on the ground. WHO. Keep them in the same places and the same height, with the same headwear, hair, clothes, packs, leggings, footwear and colours, the same 3/4 overhead camera, STYLE"
4. `rc-foot-<hero>-s`, input SE:
 "Turn everyone to face straight towards us, seen from the front and a little above: face, chest and both knees are seen from the front. Everyone stands still, both legs straight down side by side and both feet flat on the ground. WHO. Keep them in the same places and the same height, with the same faces, headwear, clothes, packs, leggings, footwear and colours, STYLE"
5. `rc-foot-<hero>-n`, input SE:
 "Turn everyone to walk straight away from us, up the picture, seen exactly from behind and a little above: the back of the head, the pack in the middle of the back, the back of the coat or shirt, and the backs of both feet side by side. We do not see their faces. Everyone stands still with both legs straight and both feet flat on the ground. WHO. Keep them in the same places and the same height, with the same headwear, hair, clothes, packs, leggings, footwear and colours, STYLE"

Check each hard: right number of people, all apart, right clothes and colours on each, right direction, normal hands, two legs each, the musket or paddle held sensibly and in one piece (one musket each, no extra barrel or stock), nothing cut off by the picture's edge. A man with a pack in SE has a pack in every view. Redo a failure with a clearer WHO, at most 4 tries a picture.

Then cut each accepted line-up:
 python tools/foot_canvas.py W split <the picture's saved path> <se|e|ne|s|n> <hero>1 <hero>2 [<hero>3]
It writes W/<person>-<view>.png and W/<person>-<view>x3.png (the person three times in a row), the input for step 2. Open one or two of the x3 pictures to see the cut is whole.

## Step 2: five pictures per person, three leg positions in each (input W/<person>-<view>x3.png)
START = "The same man is drawn three times in a row, DIRECTION. Change only the legs, differently in each drawing, so they show three moments of a walk."
KEEP = "Two legs and two feet for each man. Keep every man's head, face, clothes, arms, hands, pack, CARRIED THING, colours, size, place and the plain background exactly as they are, in the same pixel-art style."

- `rc-<person>-e-sbc`, DIRECTION "walking to the right":
 "START
 Left drawing: he stands still, both legs straight down side by side, both feet flat on the ground.
 Middle drawing: one leg stands straight down under the body with the foot flat on the ground, and the other leg is bent behind it, its lower leg raised backwards, the foot lifted off the ground behind him.
 Right drawing: one leg stands straight under the body with the foot flat on the ground, and the other knee is bent and raised in front, with its foot lifted off the ground, hanging below the knee.
 KEEP"
- `rc-<person>-se-abc`, DIRECTION "walking down and to the right":
 "START
 Left drawing: a long walking stride: one leg reaches far forward, down and to the right, with the heel on the ground, and the other leg is stretched far back, up and to the left, with only the toes on the ground. The knees are wide apart.
 Middle drawing: (as above)
 Right drawing: (as above)
 KEEP"
- `rc-<person>-ne-abc`, DIRECTION "seen from behind, walking away from us up and to the right":
 "START
 Left drawing: a long walking stride: one leg reaches far forward, up and to the right, away from us, and the other leg is stretched far back, down and to the left, towards us, with the heel raised and only the toes on the ground. The legs are wide apart.
 Middle drawing: one leg stands straight down under the body with the foot flat on the ground, and the other leg is bent behind it, its lower leg raised backwards towards us, so the sole of the lifted foot shows.
 Right drawing: one leg stands straight under the body with the foot flat on the ground, and the other knee is bent and raised forward, up and to the right, with its foot lifted off the ground.
 KEEP" (say "back of the head" instead of "face")
- `rc-<person>-s-slr`, DIRECTION "walking straight towards us":
 "START
 Left drawing: he stands still, both legs straight down side by side, both feet flat on the ground at the same height.
 Middle drawing: the leg on the left side of his body in the picture is lifted, with its knee bent and raised towards us and its foot off the ground; the leg on the right is straight with its foot flat on the ground.
 Right drawing: the leg on the right side of his body in the picture is lifted, with its knee bent and raised towards us and its foot off the ground; the leg on the left is straight with its foot flat on the ground.
 KEEP"
- `rc-<person>-n-slr`, DIRECTION "seen from behind, walking straight away from us":
 "START
 Left drawing: he stands still, both legs straight down side by side, both feet flat on the ground at the same height.
 Middle drawing: the leg on the left side of the picture is bent at the knee with its lower leg raised back towards us, so the sole of that foot faces us, off the ground; the leg on the right is straight with its foot flat on the ground.
 Right drawing: the leg on the right side of the picture is bent at the knee with its lower leg raised back towards us, so the sole of that foot faces us, off the ground; the leg on the left is straight with its foot flat on the ground.
 KEEP"

A WOMAN IN A LONG SKIRT: say "she", change "only her feet and the hem of her skirt", and use these poses instead (add "Her skirt stays as long as it is and her legs stay hidden under it."):
 a = "a walking step: one shoe reaches forward from under the skirt with the heel on the ground, the other shoe is far behind with only the toes on the ground, and the hem is spread between them"
 b = "her feet are close together under the skirt, one flat on the ground and the heel of the other lifted behind; the hem hangs straight"
 c = "one foot is flat on the ground and the other is lifted just off the ground and moving forward, its toe showing in front of the hem, which her knee pushes forward a little"
 s-slr and n-slr: stands still / the foot on the left side of the picture steps forward (n: is lifted behind, its sole showing) and the hem swings to that side / the same on the right.

Check every one of the three drawings: exactly two legs in the asked position (differing clearly between the three), same leg colours and footwear on both, upper body and the carried thing not moved or changed, nothing cut off at the picture's edge, no second musket or paddle. Redo a failure (at most 4 tries); if just one of the three drawings is bad, redo anyway and note which drawing to take from which try.
