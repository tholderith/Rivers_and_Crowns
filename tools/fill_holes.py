"""Fill see-through holes inside a cut-out (a portrait, say) before a Qwen repaint.

    python tools/fill_holes.py <cut-out.png|webp> <out.png> [closing iterations, default 10]

Qwen-Image 2.1 paints over a hole as if the background showing through were part of the picture (a grey
patch in a coat), so holes are filled first: enclosed pixels that are not solid get the colour of their
solid neighbours, spread with wider and wider blurs. The result goes on flat grey (128) as an RGB PNG,
ready to give to studio_image; <out>-mask.png outlines the filled holes in green for checking.
Needs Pillow, numpy and scipy.
"""
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

if len(sys.argv) < 3:
    raise SystemExit(__doc__)
src, out = sys.argv[1], sys.argv[2]
it = int(sys.argv[3]) if len(sys.argv) > 3 else 10
im = np.array(Image.open(src).convert("RGBA")).astype(np.float32)
a = im[..., 3]
closed = ndi.binary_closing(a > 200, structure=ndi.generate_binary_structure(2, 1), iterations=it)
holes = ndi.binary_fill_holes(closed) & (a < 200)
known = (a >= 200).astype(np.float32)
rgb = im[..., :3]
fixed, done = rgb.copy(), known > 0
for s in (2, 4, 8, 16, 32, 64):
    w = ndi.gaussian_filter(known, s)
    c = np.stack([ndi.gaussian_filter(rgb[..., i] * known, s) for i in range(3)], -1)
    ok = (w > 0.02) & ~done & holes
    fixed[ok] = c[ok] / w[ok, None]
    done |= ok
alpha = a.copy()
alpha[holes] = 255
filled = Image.fromarray(np.dstack([fixed, alpha]).clip(0, 255).astype(np.uint8), "RGBA")
grey = Image.new("RGBA", filled.size, (128, 128, 128, 255))
grey.alpha_composite(filled)
grey.convert("RGB").save(out)
d = np.array(grey.convert("RGB"))
d[holes & ~ndi.binary_erosion(holes, iterations=2)] = (0, 255, 0)
Image.fromarray(d).save(out.rsplit(".", 1)[0] + "-mask.png")
print(src, "hole px", int(holes.sum()))
