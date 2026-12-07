"""Cut a Studio hero edit into a map sprite: python cut_hero.py <studio.png> <source hero id> <out.webp>
Scales so the solid figure height matches the source hero sprite (so size on the map matches)."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage
ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / 'tools'))
from cut_sprites import background_mask, soften_shadows

def solid_h(a):
    ys, xs = np.nonzero(a > 200); return ys.max() - ys.min(), xs.max() - xs.min()

src, hid, out = sys.argv[1:4]
tol = float(sys.argv[4]) if len(sys.argv) > 4 else 40
im = np.array(Image.open(src).convert('RGBA'))
bg = background_mask(im, tol)
base = np.median(im[..., :3][bg].astype(np.float32), axis=0)
im = im.copy(); im[bg, 3] = 0
fg = ~bg
lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=6))
sizes = ndimage.sum(fg, lab, range(1, n + 1))
keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 0.05 * sizes.max()])
fg &= keep
im[..., 3] = np.where(fg, im[..., 3], 0)
soften_shadows(im, ~fg, base, from_row=int(im.shape[0] * 0.55))
ys, xs = np.nonzero(im[..., 3] > 8)
im = im[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
idle = np.array(Image.open(ROOT / 'public/assets/sprites/heroes' / (hid + '.webp')).convert('RGBA'))
ih, iw = solid_h(idle[..., 3]); nh, nw = solid_h(im[..., 3])
k = ih / nh
res = Image.fromarray(im).resize((round(im.shape[1] * k), round(im.shape[0] * k)), Image.LANCZOS)
res.save(out, quality=95, method=6)
print(out, res.size, 'idle', idle.shape[1], idle.shape[0], 'k', round(k, 3))
