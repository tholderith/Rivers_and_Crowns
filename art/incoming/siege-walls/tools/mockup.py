# Composite candidate wall pieces onto a real battle screenshot (1600x900, the BattleView canvas)
# at true scale, using the same hex geometry as src/render/battleView.ts.
import math
from PIL import Image, ImageEnhance

W, H = 1600, 900
R = 64
HW = math.sqrt(3) * R
COLS = 11
X0 = (W - (COLS * HW + HW / 2)) / 2 + HW / 2
Y0 = 222
RS = R * 1.5
UNIT_H = 118


def center(col, row):
    return (X0 + col * HW + (HW / 2 if row & 1 else 0), Y0 + row * RS)


def ground_line(piece):
    """Lower (near) end and upper (far) end of the wall's ground line, plus wall height (px)."""
    a = piece.getchannel('A').load()
    w, h = piece.size
    bottoms, heights = [], []
    for x in range(w):
        ys = [y for y in range(h) if a[x, y] > 128]
        if len(ys) > 3:
            bottoms.append((x, max(ys)))
            heights.append(max(ys) - min(ys))
    n = len(bottoms)
    core = bottoms[n // 10: n - n // 10]
    # least-squares line through the per-column bottoms
    mx = sum(p[0] for p in core) / len(core)
    my = sum(p[1] for p in core) / len(core)
    sxx = sum((p[0] - mx) ** 2 for p in core)
    slope = sum((p[0] - mx) * (p[1] - my) for p in core) / sxx
    x0, x1 = bottoms[0][0], bottoms[-1][0]
    p0 = (x0, my + slope * (x0 - mx))
    p1 = (x1, my + slope * (x1 - mx))
    heights.sort()
    hgt = heights[len(heights) // 2]
    lower, upper = (p0, p1) if p0[1] >= p1[1] else (p1, p0)
    return lower, upper, hgt


def place(canvas, piece, A, B, wall_h, shade=1.0):
    """Draw piece so its ground line runs from A (lower/near screen point) to B (upper/far),
    posts kept vertical, wall height scaled to wall_h px."""
    lower, upper, hgt = ground_line(piece)
    # mirror if the piece rises the other way from the target
    if (upper[0] - lower[0]) * (B[0] - A[0]) < 0:
        piece = piece.transpose(Image.FLIP_LEFT_RIGHT)
        lower, upper, hgt = ground_line(piece)
    if shade != 1.0:
        rgb = ImageEnhance.Brightness(piece.convert('RGB')).enhance(shade)
        rgb.putalpha(piece.getchannel('A'))
        piece = rgb
    dxp = upper[0] - lower[0]
    sx = (B[0] - A[0]) / dxp
    hs = wall_h / hgt
    shear = (B[1] - A[1] - hs * (upper[1] - lower[1])) / dxp
    # forward map: X = A.x + sx*(x - lx); Y = A.y + hs*(y - ly) + shear*(x - lx)
    # inverse: x = lx + (X - A.x)/sx ; y = ly + (Y - A.y - shear*(x - lx))/hs
    w, h = piece.size
    corners = [(x, y) for x in (0, w) for y in (0, h)]
    fx = [A[0] + sx * (x - lower[0]) for x, y in corners]
    fy = [A[1] + hs * (y - lower[1]) + shear * (x - lower[0]) for x, y in corners]
    ox, oy = math.floor(min(fx)), math.floor(min(fy))
    ow, oh = math.ceil(max(fx)) - ox, math.ceil(max(fy)) - oy
    # inverse affine for PIL: input = M * output
    a = 1 / sx
    c = lower[0] + (ox - A[0]) / sx
    d = -shear / (sx * hs)
    e = 1 / hs
    f = lower[1] + (oy - A[1]) / hs - shear * (ox - A[0]) / (sx * hs)
    out = piece.transform((ow, oh), Image.AFFINE, (a, 0, c, d, e, f), resample=Image.BICUBIC)
    canvas.alpha_composite(out, (ox, oy))


def place_uniform(canvas, piece, at, width, shade=1.0, mirror=False):
    """Draw piece scaled uniformly to `width` px, with the midpoint of its ground line at `at`.
    This is how phase 2 would draw it (one Sprite, anchor at the ground-line midpoint)."""
    if mirror:
        piece = piece.transpose(Image.FLIP_LEFT_RIGHT)
    lower, upper, _ = ground_line(piece)
    s = width / piece.width
    p = piece.resize((round(piece.width * s), round(piece.height * s)), Image.LANCZOS)
    if shade != 1.0:
        rgb = ImageEnhance.Brightness(p.convert('RGB')).enhance(shade)
        rgb.putalpha(p.getchannel('A'))
        p = rgb
    mx, my = (lower[0] + upper[0]) / 2 * s, (lower[1] + upper[1]) / 2 * s
    canvas.alpha_composite(p, (round(at[0] - mx), round(at[1] - my)))
    return (mx / p.width, my / p.height)  # anchor as fractions, for phase 2


def unit_sprite(path):
    im = Image.open(path).convert('RGBA')
    s = min(UNIT_H / im.height, 150 / im.width)
    return im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
