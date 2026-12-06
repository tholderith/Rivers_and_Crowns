# Siege walls v5

Wall hexes are cover hexes that defenders stand in, so the walls run along the attackers' (west) edges of the
column-8 hexes, 6 px inside the column:

- walls 1 (rows 1, 3, 5): a "<" bracket on the NW, W and SW edges of each hex.
- walls 2 (rows 0-2 and 4-6): one zigzag wall along the column's west edges, open at row 3's west edge (the gate).

The walls are small 3D models (posts, rails, a stone curtain with merlons, gate towers) splat-rendered in the battle
art's projection: the ground is top-down and things stand straight up, with a slight lean to the west. Each pixel
keeps its ground y, which picks the row slice that owns it, so units layer correctly in front of and behind the wall.

    python tools/make_walls_v5.py <out_dir> [--sheet sheet.png]

Copy `<out_dir>/*.webp` to `public/assets/sprites/B-10/`. Slice geometry is in `WALL_SLICE` in `src/render/assets.ts`.
v1 to v4 (straight or diagonal walls, AI paint-overs) are in this branch's history: they ran the wrong way, cut through
defending units, or didn't read as palisades.
