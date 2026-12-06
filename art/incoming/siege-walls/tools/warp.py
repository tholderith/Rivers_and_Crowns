# Shear an existing front-facing wall sprite into a steep oblique wall
# (near end lower-left, far end upper-right), pasted on flat parchment as an edit input.
# usage: python warp.py SRC DST K S   (K = horizontal squeeze, S = rise per unit of source width)
import sys
from PIL import Image

src, dst, k, s = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
im = Image.open(src).convert('RGBA')
w, h = im.size
nw = int(w * k)
rise = int(w * s)
# output (X, Y) samples input (X/k, Y - rise + X*s/k): columns further right move up
out = im.transform((nw, h + rise), Image.AFFINE, (1 / k, 0, 0, s / k, 1, -rise), resample=Image.BICUBIC)
out = out.crop(out.getbbox())
W = 1024
sc = min(820 / out.height, 820 / out.width)
out = out.resize((int(out.width * sc), int(out.height * sc)), Image.LANCZOS)
bg = Image.new('RGBA', (W, W), (240, 226, 192, 255))
bg.alpha_composite(out, ((W - out.width) // 2, (W - out.height) // 2))
bg.convert('RGB').save(dst)
print(dst, out.size)
