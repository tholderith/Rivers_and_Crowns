# Flood-fill background removal, same logic as cut() in
# C:\Users\torey\Documents\Rivers and Crowns\cutout_rc.py (copied, because that script runs its
# batch on import). Adds a 1-px alpha erode to drop the parchment fringe.
# usage: python cutout.py SRC DST [TOL]
import sys
from collections import deque
from PIL import Image, ImageFilter


def cut(im, tol=44, holes=0):
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    border = ([px[x, 0] for x in range(w)] + [px[x, h - 1] for x in range(w)] +
              [px[0, y] for y in range(h)] + [px[w - 1, y] for y in range(h)])
    bg = tuple(sorted(c[i] for c in border)[len(border) // 2] for i in range(3))

    def near(c):
        return sum(abs(c[i] - bg[i]) for i in range(3)) <= tol
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.extend([(x, 0), (x, h - 1)])
    for y in range(h):
        q.extend([(0, y), (w - 1, y)])
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        if not near(px[x, y]):
            continue
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                q.append((nx, ny))
    if holes:  # also clear enclosed background pockets (e.g. under a platform)
        for y in range(h):
            for x in range(w):
                c = px[x, y]
                if c[3] and sum(abs(c[i] - bg[i]) for i in range(3)) <= holes:
                    px[x, y] = (0, 0, 0, 0)
    a = im.getchannel('A').load()
    lab = [0] * (w * h)
    sizes = {}
    n = 0
    for y0 in range(h):
        for x0 in range(w):
            if a[x0, y0] == 0 or lab[y0 * w + x0]:
                continue
            n += 1
            st = [(x0, y0)]
            lab[y0 * w + x0] = n
            c = 0
            while st:
                x, y = st.pop()
                c += 1
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and a[nx, ny] and not lab[ny * w + nx]:
                        lab[ny * w + nx] = n
                        st.append((nx, ny))
            sizes[n] = c
    if sizes:
        big = max(sizes.values())
        keep = {k for k, v in sizes.items() if v >= 0.30 * big}
        for y in range(h):
            for x in range(w):
                if a[x, y] and lab[y * w + x] not in keep:
                    px[x, y] = (0, 0, 0, 0)
    alpha = im.getchannel('A').filter(ImageFilter.MinFilter(3))
    im.putalpha(alpha)
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def soften_shadow(im, sat=40, light=140):
    """Turn leftover pale, unsaturated pixels (the generated contact shadow) into a translucent
    black shadow. Only for timber pieces: it would eat grey stone."""
    im = im.convert('RGBA')
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a and max(r, g, b) - min(r, g, b) < sat and (r + g + b) / 3 > light:
                lum = (r + g + b) / 3
                px[x, y] = (20, 16, 10, int(max(0, min(160, (250 - lum) * 1.6))))
    return im


if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    tol = int(sys.argv[3]) if len(sys.argv) > 3 else 44
    out = cut(Image.open(src), tol)
    out.save(dst)
    print(dst, out.size)
