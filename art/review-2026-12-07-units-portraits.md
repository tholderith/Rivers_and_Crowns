# Review of units and portraits, 2026-12-07 (before and after regenerating with Qwen-Image 2.1)

Every unit's four poses (ready, attack, reload, defeated) at full size on magenta and at game size,
and every hero portrait on magenta. What was found, by kind, then by unit.

## Across the set

- **Cut-out faults** (flood fill from parchment or navy): holes where clothing matched the background
  (white stockings, navy coats, a tricorn's lining, smoke), cream fringes between legs and inside bows,
  parchment ground patches under animals, guns and fallen men.
- **Different men from pose to pose:** clothes, hats and leggings change, or a different man appears.
- **Different numbers of men from pose to pose** (two in one pose, one in the next).
- **Reload poses that don't reload:** a man standing or running with his gun; gun crews ramming the
  breech instead of the muzzle.
- **Two looks:** the French, Haudenosaunee and neutral units are crisp pixel-art with dark outlines; the
  English and Wabanaki units (made later by repainting) are smoother and flatter, close to cartoon.
- **Props out of place:** shields with metal bosses, a hooded cloak, a canoe in a reload pose, a log
  that appears only in the reload pose.
- **Portraits:** six have cut-out holes; one (H-HD-01) is pixel-art where the rest are painted.

## Units

| Unit | Found |
|---|---|
| U-FR-01 Habitant Militia | Right man's red leggings only in ready; cream patches between legs; smoke tinted by the cut-out; parchment under the fallen |
| U-FR-02 Voyageurs | Red-cap man's red trousers only in reload; parchment under the fallen |
| U-FR-03 Troupes de la Marine | One man, two men, one man, one man; reload pose just holds the musket |
| U-FR-04 Colour Party | Drummer missing from the reload pose |
| U-FR-05 Field Gun | Rammer goes to the breech; right gunner's rammer ends in a musket stock; parchment under the gun |
| U-FR-06 Grenadiers | Cream fringes between legs; otherwise consistent |
| U-FR-07 Mounted Militia | A red knee in one pose; one fallen rider loses his cap; parchment under the fallen |
| U-HD-01 Scouts | Hole in the chest (ready); reload pose is running; hat gone when fallen |
| U-HD-02 Bowmen | Cream left inside every bow |
| U-HD-03 Musket Warriors | One man in defeated; cream between legs |
| U-HD-04 Club Warriors | The second man is a different man in every pose; defeated shows a third man, alone |
| U-HD-05 War Captain's Band | Three, three, one, three men; the fallen have different hair |
| U-HD-06 Sharpshooters | A mossy log only in reload; cream patches |
| U-HD-07 Slat-Armour Guards | Headband, cap and red cap swap between men; metal-bossed shields |
| U-NE-01 Wolves | Two, one, two, two wolves; parchment patches under the feet |
| U-NE-02 Black Bear | Parchment patches under the feet |
| U-NE-03 Deserters | One, two, one, two men; the redcoat's tricorn becomes a bandana; hole in a leg |
| U-NE-04 Catamount | Parchment patches; otherwise fine |
| U-NE-05 River Brigands | A canoe on dry land in the reload pose |
| U-EN-01 Redcoat Regulars | Holes in the white stockings; smooth look |
| U-EN-02 Provincial Militia | One man in attack; holes in stockings |
| U-EN-03 Rangers | Hole in the attack pose; soft look |
| U-EN-04 Pioneers | Cartoon look; the right man has no tool in the attack pose |
| U-EN-05 Provincial Troopers | One, two, one riders; cartoon look |
| U-EN-06 Marines | Recolour of U-EN-01; smooth look |
| U-EN-07 Royal Artillery | Recolour of U-FR-05 with the same rammer faults; holes in the smoke |
| U-WB-01 River Hunters | Cape only in ready and reload |
| U-WB-02 Harpooners | Spear-like harpoons; flat look |
| U-WB-03 Canoe Raiders | One man in defeated |
| U-WB-04 Coast Watchers | Reload pose is running; flat look |
| U-WB-05 Musket Hunters | Hole in the attack pose; a log only in reload |
| U-WB-06 War Party | A hooded black cloak, hood only in reload; looks out of period |
| U-WB-07 Sagamore's Band | Checked-shirt man only in ready; three, three, two, three men |

## Portraits

| Portrait | Found |
|---|---|
| H-FR-01 | Holes in the tricorn's lining, the coat and the ribbon |
| H-FR-03 | Holes in the sleeve and coat |
| H-HD-01 | Pixel-art where the others are painted; hole in the skirt |
| H-HD-03 | Large holes in the navy coat |
| H-NE-01 | Small holes at the robe's hem |
| H-WB-01 | Small holes at the coat's hem |
| Others (H-EN-01–03, H-FR-02, H-HD-02, H-WB-02–03) | No faults found |

## After the Qwen-Image 2.1 pass (same day)

Every unit sheet (33) and every portrait (13) had one Qwen repaint pass with a real transparent background
(method in [docs/art-pipeline.md](../docs/art-pipeline.md)). That closed every cut-out hole, fringe and
parchment patch listed above. Shadows are now drawn in code, the same under every pose. Each unit and
portrait was then reviewed again at full size on magenta and at game size, and checked in battle.
`python tools/unit_sheet.py holes` finds no hole larger than a speck.

**Fixed with single-change edits** (one pose edited alone and pasted back, unless noted):

| Unit | Change |
|---|---|
| U-FR-01 | Grey leggings in every pose (whole-sheet edit) |
| U-FR-02 | Grey trousers in reload (whole-sheet edit) |
| U-FR-03 | Two soldiers in ready and reload, as in attack |
| U-FR-04 | Drummer added to reload |
| U-HD-04 | The second man is the same young man in a white shirt and red head-wrap in every pose |
| U-HD-05 | Three men in reload, as in the other poses |
| U-HD-07 | One blue headband throughout; plain wooden shields (no metal bosses) and wooden clubs; tan leggings on every man; the attack pose's headband man repainted with brows, eye and mouth, because his face read as blank at game size |
| U-NE-01 | Two wolves in attack |
| U-NE-03 | The deserter keeps his tricorn when fallen (whole-sheet edit) |
| U-NE-05 | No canoe: the brigands reload on foot |
| U-EN-02 | The second man in attack, behind the first, aiming |
| U-EN-04 | The right man swings an axe in attack |
| U-EN-05 | Two riders in ready and reload |
| U-WB-01 | No cape in ready or reload |
| U-WB-06 | His coat in reload, no hood |
| U-WB-07 | White shirt and red sash in ready, as in the other poses |

Portraits: holes filled in code before the repaint (H-FR-01, H-FR-03, H-HD-03, H-HD-01). H-HD-01 is now
painted like the others, and the tricorn under H-FR-01's arm was repainted.

**Left as is** (small, or a choice rather than a fault):

- The English units keep their smoother look; the repaint sharpened their outlines but did not make them
  pixel-art like the French.
- A defeated pose with one man where the others show two (U-HD-03, U-HD-04, U-FR-02, U-EN-03, U-WB-01,
  U-WB-02, U-WB-03, U-WB-06), and U-HD-01 Scouts, one man in every pose: read as the last man falling.
- Reload poses that hold the gun rather than load it: U-HD-03 (right man has no musket in reload), U-HD-05
  (the added men hold their muskets), U-NE-05 (left man stands at ready). U-HD-01 and U-WB-04 reload on the
  run. U-FR-05 and U-EN-07 now ram the muzzle.
- The mossy log behind U-HD-06 and U-WB-05 when they reload: cover, kept.
- U-HD-07: the headband man is bare-armed in ready only; both fallen men wear the blue headband.
- U-EN-04: the left man's axe head shows behind the right man in attack.
- U-EN-05: the second horse in reload is a little smaller. U-NE-01's attack and reload are nearly the same
  picture (wolves never reload, so that pose is not shown).
- Specks at the join of muzzle flame and smoke (U-FR-05, U-EN-07), a sleeve gap (U-FR-01), a spot on
  trousers (U-HD-07): invisible at game size.
- H-FR-01: a small gap between the coat tails at the bottom; H-HD-01: a tiny hole beside the left earring.
  Both are under the circle's crop or too small to see.

## Face and four-pose sweep (same day)

U-HD-07's attack pose shipped with a face that read as blank, and his facial hair changed between poses.
Every unit was then checked man by man across his four poses: face and facial hair, headgear and feathers,
shirt, trousers and leggings, weapon, size, and the number of men. Faces were checked again in a strip at
full size and in a row at game size (118 px). A face hidden behind a gun or an arm counted as missing.

| Unit | Fixed |
|---|---|
| U-EN-02 | Attack: a clear face, matching ready |
| U-EN-03 | Attack face matched to ready; defeated man has his moustache |
| U-EN-04 | Reload: a hand axe instead of a shovel; defeated: one felling axe instead of a fused shovel-axe |
| U-EN-06 | Ready: no feather in the right man's hat (none in the other poses) |
| U-EN-07 | Ready face matched; reload: two gunners, not three; defeated: the moustached gunner keeps his moustache, the other gunner has a face |
| U-FR-01 | Defeated: the same two men as ready (grey-haired man with moustache kneeling, young clean-shaven man lying) |
| U-FR-02 | Reload face matched; attack: the blue-cap man clean-shaven as elsewhere; defeated: the red-cap man has his moustache |
| U-FR-05 | Same as U-EN-07 |
| U-FR-06 | Ready and attack faces matched; defeated: the kneeling man has his moustache |
| U-FR-07 | Reload rider's breeches tan like the others; defeated men in red caps with moustaches |
| U-HD-01 | Attack: a clear face and red leggings; defeated: his feathered cap |
| U-HD-02 | Feathers and red leggings on the same archer in every pose (attack and reload had them on the wrong man) |
| U-HD-04 | Headband man's sash, boots and leggings match across poses; defeated man has the feathered cap, red leggings and his club; ready: the young man's shirt is cream with long sleeves, as elsewhere |
| U-HD-05 | Ready face matched; defeated captain has his headdress and scalp lock |
| U-HD-07 | Both men young and clean-shaven in every pose, with clear features at game size; linen sleeves and a plain wooden shield in ready; olive cap on the fallen man |
| U-NE-03 | Two men in ready and reload, not one; reload: the red-coat man primes the pan; attack: the head-cloth man's breeches blue-grey as elsewhere; reload: head-cloth man scaled to 0.89 in code (he stood a head taller than in the other poses) |
| U-NE-05 | Attack face, reload legs and defeated men matched to ready; defeated: his hand axe instead of a second musket, and his moustache |
| U-WB-01 | Attack: the standing man in his checked shirt and belt, not a red sash; the kneeling man's face shows below the other man's musket |
| U-WB-02 | Ready face matched; steel spearheads throughout; attack: the checked-shirt man's face shows in front of his arm; reload: the red-cap man's trousers grey as elsewhere |
| U-WB-03 | Faces matched; ready and attack: axes, not knives, in both men's hands; the red blanket on the tan-shirt man in every pose; a stray handle removed in reload |
| U-WB-06 | Warrior's face and chest paint and the coat man's moustache in every pose; defeated: his club, not an axe |
| U-WB-07 | Defeated captain matched to ready; reload: three men, as elsewhere; every shirt cream (two were bright white) |

What went wrong in the edits, and how each was handled (now in [art-pipeline.md](../docs/art-pipeline.md)):
taking off facial hair often blanked the face; two changes in one edit spread to the other man; an added man
copied the reference's action pose; a man added by description came out younger and in a cleaner style than
in his other poses; an edit left a speck in a cell corner.
