# Riders: how their gallop is made

A mounted hero has five drawn views (side, three-quarter towards and away, straight towards and away; the map
mirrors the first three), each with a standing picture and a six-frame gallop. First made 2026-12-15 for Élise
Marchand and the two English riders, 27 pictures each, about 28 s a picture.

1. Draw the pictures with the Studio (below), named `rc-<heroId>-<view>-<frame>`.
2. `python tools/ride_pack.py collect <heroId>` copies the newest of each into `art/ride/<heroId>/` and records them in
   `art/model-provenance.json` (`--pick ne-c=<part of a file name>` to take another try).
3. `python tools/ride_pack.py build <heroId> --preview <folder>` cuts them out, levels and packs them into
   `public/assets/sprites/heroes/<heroId>-ride.webp` and `src/data/ride.json`. Look at the sheet on magenta.
4. Nothing else: the map plays any hero that has an entry in `ride.json` (`src/render/ride.ts`, `mapView.ts`).

Why it works: each view's frames are edits of **one master picture**, so the man, the saddle and the horse's body stay
pixel for pixel and only the legs and tail change. The old walk cycles asked for one leg at a time, and the rest of
the horse never moved. The code does what the pictures can't: sets the landing feet on the ground, lifts the horse
between strides, tips it nose down and nose up, and keeps the shadow on the ground.

Things to know
- Leave the background parchment (no `transparent`): the next edit needs it, and the tool cuts it out. It looks for
  background closed in by reins and legs only low on the figure, because a white blaze or a pale coat matches it too.
- Straight on, one leg lifted is drawn once and mirrored.
- Say "four legs and four hooves in all": without it the three-quarter view from behind lost a front leg.

The wording, with `<work>` a folder holding the rider's standing picture on parchment as `canvas.png` (1088x960, the
figure 690 px tall), and RIDER / HORSE a sentence on each:

## Step 1: five master pictures (one at a time; look hard at each; redo until right, at most 4 tries)
When a master is accepted, copy it to W with the name shown, and use that copy as the input for step 2.

- `rc-<H>-se-a`, input <work>/canvas.png, copy to <work>/SE.png:
  "Change the horse to a gallop at full stretch, coming towards us down and to the right: both front legs reach far forward towards us, both hind legs are stretched far back behind, and the tail streams out behind. All four legs are visible. Remove the grey shadow on the ground. Keep the rider, the horse's head, neck, body, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style. No ground, no shadow."
- `rc-<H>-e-a`, input <work>/canvas.png, copy to <work>/E.png:
  "Turn the horse and rider to a full side view, in exact profile, facing right: the whole length of the horse is seen from its right side, with its head in profile pointing right and its tail on the left. The horse gallops at full stretch: both front legs reach far forward, both hind legs are stretched far back, the neck is stretched forward and the mane and tail stream out behind. The rider leans slightly forward in the saddle, in profile, holding the reins in both hands. Same rider: RIDER. Same horse: HORSE. In the same crisp pixel-art style with dark outlines and painterly shading. No ground, no shadow, plain background."
- `rc-<H>-ne-stand`, input <work>/canvas.png, copy to <work>/NE.png:
  "Show the same horse and rider from behind, riding away from us up and to the right: we see the horse's rump and tail nearest to us on the left, its back, and the back of its neck and ears further away on the right, and the rider's back, the back of the coat and the back of the hat. We do not see the horse's face or the rider's face. The horse stands with all four legs straight down. Same rider: RIDER. Same horse: HORSE. The same 3/4 overhead camera, the same crisp pixel-art style with dark outlines and painterly shading. No ground, no shadow, plain background."
- `rc-<H>-s-l`, input <work>/canvas.png, copy to <work>/S.png:
  "Turn the horse and rider to face straight towards us, riding down towards the viewer, seen from a little above: the horse's head and chest are nearest, in the middle, with its body behind it, and the rider's face, chest and both knees are seen from the front, one leg on each side of the horse. The horse canters: one front leg is lifted with a bent knee, the other front leg is planted. Same rider: RIDER. Same horse: HORSE. In the same crisp pixel-art style with dark outlines and painterly shading. No ground, no shadow, plain background."
- `rc-<H>-n-l`, input <work>/NE.png (the accepted master), copy to <work>/N.png:
  "Turn the horse and rider to ride straight away from us, up the picture, seen from behind and a little above: the horse's rump and tail are nearest, in the middle, the rider's back and the back of the hat above them, and only the tips of the horse's ears and the top of its neck show beyond the rider. One of the rider's legs is on each side of the horse. The horse canters: one hind leg is lifted with the underside of the hoof showing, the other is planted. Same colours, coat, hat and saddle cloth, in the same crisp pixel-art style with dark outlines and painterly shading. No ground, no shadow, plain background."

All five must show the SAME man (face, hair, hat, coat, breeches, boots), the same horse colour, mane, tail and saddle cloth as canvas.png.

## Step 2: the gallop frames (send 3-4 calls per message)
KEEP-E = "Keep the rider, the horse's head, neck, body, saddle cloth, colours, size, side view and plain background exactly as they are, in the same pixel-art style."
KEEP-SE = "Keep the rider, the horse's head, neck, body, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style."
KEEP-NE = "Keep the rider, the rider's back, coat and hat, the horse's body, neck, head, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style."
FOUR = "Four legs and four hooves in all."

Side view, input <work>/E.png, names rc-<H>-e-stand, -e-b, -e-c, -e-d, -e-e, -e-f. The same six for <work>/SE.png, names rc-<H>-se-stand, -se-b ... -se-f (use KEEP-SE):
- stand: "Change only the horse's legs and tail: the horse now stands still and square, all four legs straight down with the hooves flat on the ground, and the tail hangs straight down at rest. FOUR KEEP"
- b: "Change the horse's legs to the next moment of the gallop: both front legs point straight down under the chest with their hooves on the ground, and both hind legs are still stretched out behind, lifted off the ground, with the hooves tucked up. The tail drops a little. FOUR KEEP"
- c: "Change the horse's legs to a moment of the gallop: both hind legs swing forward, strongly bent at the hock, with the hooves lifted off the ground, and both front legs are lifted with bent knees. All four feet are off the ground. The tail drops in a curve. FOUR KEEP"
- d: "Change the horse's legs to the gathered moment of the gallop, when all four feet are off the ground and bunched together under the belly: both front legs are folded back under the chest with bent knees and the hooves pointing backwards, and both hind legs are swung forward under the belly with the hooves close behind the front hooves. The tail hangs lower in a curve. FOUR KEEP"
- e: "Change the horse's legs to the moment of the gallop when the hind feet land: both hind legs are planted on the ground under the middle of the belly, reaching forward, and both front legs are lifted high in front with the knees strongly bent and the hooves hanging down. The tail curves up. FOUR KEEP"
- f: "Change the horse's legs to the push-off of the gallop: both hind legs slope backwards from the hips, pushing off, with the hooves just leaving the ground, and both front legs are raised and reach forward with slightly bent knees, off the ground. FOUR KEEP"

From behind, input <work>/NE.png, names rc-<H>-ne-a ... -ne-f (KEEP = KEEP-NE):
- a: "Change the horse's legs to a gallop at full stretch, still seen from behind and riding away up and to the right: both hind legs are stretched back towards us, off the ground, with the undersides of the two hind hooves showing, and both front legs reach forward away from us, side by side, one a little ahead of the other, so two separate front legs with two front hooves are seen to the right of the rider's boot. The tail streams out behind. FOUR KEEP"
- b: "Change the horse's legs to the next moment of a gallop, still seen from behind and riding away up and to the right: both front legs point straight down under the chest with their hooves on the ground, and both hind legs are stretched back towards us, lifted off the ground, with the undersides of the hind hooves showing. The tail drops a little. FOUR KEEP"
- c: "Change the horse's legs to a moment of a gallop, still seen from behind and riding away up and to the right: both hind legs swing forward, strongly bent at the hock, with the hooves lifted off the ground, and both front legs are lifted with bent knees. All four feet are off the ground. The tail drops in a curve. FOUR KEEP"
- d: "Change the horse's legs to the gathered moment of a gallop, still seen from behind and riding away up and to the right: all four feet are off the ground and bunched together under the belly, the hind legs swung forward under the body with bent hocks, the front legs folded back under the chest with bent knees. The tail hangs in a curve. FOUR KEEP"
- e: "Change the horse's legs to the moment of a gallop when the hind feet land, still seen from behind and riding away up and to the right: both hind legs are planted on the ground, reaching forward under the belly, and both front legs are lifted high in front with strongly bent knees and the hooves hanging down, seen to the right of the rider's boot. The tail curves up. FOUR KEEP"
- f: "Change the horse's legs to the push-off of a gallop, still seen from behind and riding away up and to the right: both hind legs slope back towards us from the hips, pushing off, with the hooves just leaving the ground, and both front legs are raised and reach forward with slightly bent knees, seen to the right of the rider's boot. The tail streams behind. FOUR KEEP"

Straight on, input <work>/S.png:
- rc-<H>-s-stand: "Change only the horse's legs: the horse now stands still and square, facing us, both front legs straight down side by side with their hooves flat on the ground at the same height, and the two hind legs just visible behind them. Keep the rider, the horse's head, chest, bridle, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style."
- rc-<H>-s-d: "Change only the horse's legs: the horse gallops straight towards us and all four feet are off the ground, gathered up under it. Both front legs are folded: the knees are lifted towards us, side by side at the same height, and the lower legs are tucked back under them so the hooves hang just below the knees. The hind hooves are just visible between and below them. Keep the rider, the horse's head, chest, bridle, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style."

Straight away, input <work>/N.png:
- rc-<H>-n-stand: "Change only the horse's hind legs and tail: the horse now stands still and square, seen from behind, both hind legs straight down side by side with their hooves flat on the ground at the same height, and the tail hangs straight down between them. The front legs are hidden behind. Keep the rider, coat, hat, the horse's rump, ears, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style."
- rc-<H>-n-a: "Change only the horse's hind legs and tail: the horse gallops straight away from us and both hind feet are off the ground together, kicked back towards us side by side at the same height, so the undersides of both hind hooves face us. The tail is lifted and swings a little to one side. Keep the rider, coat, hat, the horse's rump, ears, saddle cloth, colours, size, viewing angle and plain background exactly as they are, in the same pixel-art style."

## Check every frame against its master (redo a failure, at most 3 tries)
- exactly the right legs (four legs and four hooves; from the front two front legs, from behind two hind legs), in the asked pose; no extra, missing or floating leg;
- the rider, hat, face, horse head, body and saddle cloth have not moved, changed colour or changed size;
- both hands on the reins, nothing new in the picture, no shadow or ground, nothing cut off at the edge.

