#!/usr/bin/env python3
"""Make the empty version of a town painting without a second image-model pass.

The image editors we have move and restyle things when asked to "remove the buildings", so the empty
base can't be diffed against the built painting. Instead each building gets a hand-drawn outline (or a
colour segmentation inside a rough outline, for palisades). This script

  * fills every outline in the built painting with grass / water / shore texture sampled from clean
    parts of the same painting (quilted patches, colour-matched to the surroundings) and a trampled
    plot of bare earth, which gives the empty base, written to art/incoming/<empty>.webp, and
  * writes each building's mask (the outline itself) to art/towns/masks/<name>/<layer>.png, plus the
    config for tools/town_layers.py (art/towns/<name>.json) that cuts the layers with those masks.

Because a layer is the built painting's own pixels inside its mask, and the base is untouched outside the
masks, base + all layers is exactly the built painting: no seams, no halos.

    python3 tools/town_fill.py art/towns/english_fill.json
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent


WATER_PCT = 55  # water colour is taken from the brighter part of the surrounding water (set "water_pct" in the config)


def raster(shape, poly):
    im = Image.new("L", (shape[1], shape[0]), 0)
    ImageDraw.Draw(im).polygon([tuple(p) for p in poly], fill=255)
    return np.asarray(im) > 0


def quilt(shape, exemplars, rng, patch=44, ov=12):
    """A texture of the given (h, w) made from random patches of the exemplar images."""
    h, w = shape
    patch = int(min(patch, min(min(e.shape[:2]) for e in exemplars) - 1)); ov = min(ov, patch // 3)
    out = np.zeros((h, w, 3)); wt = np.zeros((h, w, 1))
    ramp = np.minimum(1, (np.arange(patch) + 1) / ov); ramp = np.minimum(ramp, ramp[::-1])
    win = (ramp[:, None] * ramp[None, :])[..., None] + 1e-3
    step = patch - ov
    for y in range(-rng.integers(step), h, step):
        for x in range(-rng.integers(step), w, step):
            ex = exemplars[rng.integers(len(exemplars))]
            sy = rng.integers(ex.shape[0] - patch); sx = rng.integers(ex.shape[1] - patch)
            p = ex[sy:sy + patch, sx:sx + patch]
            y0, x0 = max(y, 0), max(x, 0); y1, x1 = min(y + patch, h), min(x + patch, w)
            if y1 <= y0 or x1 <= x0: continue
            pw = win[y0 - y:y1 - y, x0 - x:x1 - x]
            out[y0:y1, x0:x1] += p[y0 - y:y1 - y, x0 - x:x1 - x] * pw
            wt[y0:y1, x0:x1] += pw
    return out / np.maximum(wt, 1e-6)


def hue_of(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    return np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360


def fill_piece(img, mask, free, exemplars, rng, ring=7, sigma=18, kind="grass"):
    """Replace the masked pixels with quilted texture, colour-matched to the ring of pixels around them."""
    ys, xs = np.where(mask)
    y0, y1, x0, x1 = max(ys.min() - 40, 0), min(ys.max() + 41, img.shape[0]), max(xs.min() - 40, 0), min(xs.max() + 41, img.shape[1])
    sub = (slice(y0, y1), slice(x0, x1))
    m = mask[sub]
    tex = quilt(m.shape, exemplars, rng, *((100, 40) if kind in ("water", "gravel") else ()))
    ringm = nd.binary_dilation(m, iterations=ring) & ~m & free[sub]
    h_ = hue_of(img[sub]); v_ = img[sub].max(-1) / 255
    like = {"water": (h_ > 185) & (h_ < 230), "grass": (h_ > 28) & (h_ < 52) & (v_ > 0.45) & (v_ < 0.8)}.get(kind)
    if like is not None:
        for it in (7, 14, 24):
            rm = nd.binary_dilation(m, iterations=it) & ~m & like & nd.binary_dilation(free[sub] | like, iterations=0)
            if rm.sum() > 60: ringm = rm; break
    if ringm.sum() < 20: ringm = nd.binary_dilation(m, iterations=ring + 10) & ~m
    # local colour of the texture near the edge = its own blurred value; shift it to the surroundings
    num = np.stack([nd.gaussian_filter(np.where(ringm, img[sub][..., c] - nd.gaussian_filter(tex[..., c], 6), 0), sigma) for c in range(3)], -1)
    den = nd.gaussian_filter(ringm.astype(float), sigma)[..., None]
    off = num / np.maximum(den, 1e-6)
    # far from the ring the weights vanish: fall back to the mean offset
    mean_off = np.array([(img[sub][..., c] - nd.gaussian_filter(tex[..., c], 6))[ringm].mean() for c in range(3)])
    wgt = np.clip(den * 6, 0, 1)
    off = off * wgt + mean_off * (1 - wgt)
    if kind == "water":
        # keep only the ripples of the exemplar; take the colour from a smooth field fitted to the water round the piece
        hp = tex - np.stack([nd.gaussian_filter(tex[..., c], 9) for c in range(3)], -1)
        vv = img[sub].max(-1); ringm = ringm & (vv >= np.percentile(vv[ringm], WATER_PCT))  # not the shadows under the old pier
        col = np.stack([np.where(ringm, img[sub][..., c], 0) for c in range(3)], -1)
        mean_col = np.array([img[sub][..., c][ringm].mean() for c in range(3)])
        den2 = nd.gaussian_filter(ringm.astype(float), 70)[..., None]
        num2 = np.stack([nd.gaussian_filter(col[..., c], 70) for c in range(3)], -1)
        smooth = (num2 + 0.03 * mean_col) / (den2 + 0.03)
        tex = np.clip(smooth + hp * 1.3, 0, 255); off = off * 0.0
    new = np.clip(tex + off, 0, 255)
    # ease in from the outline so the edge of the base meets the painting
    dist = nd.distance_transform_edt(m)
    a = np.clip(dist / 6.0, 0, 1)[..., None] * m[..., None]
    img[sub] = img[sub] * (1 - a) + new * a


def plot(img, cx, cy, rx, ry, dirt, rng, stakes=True):
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    y0, y1, x0, x1 = int(max(cy - ry - 20, 0)), int(min(cy + ry + 20, h)), int(max(cx - rx - 20, 0)), int(min(cx + rx + 20, w))
    Y, X = yy[y0:y1, x0:x1], xx[y0:y1, x0:x1]
    noise = nd.gaussian_filter(rng.normal(size=(y1 - y0, x1 - x0)), 5) * 5
    d = ((X - cx) / rx) ** 2 + ((Y - cy) / ry) ** 2 + noise * 0.25
    a = np.clip((1.0 - d) * 7, 0, 1)[..., None]
    tex = quilt((y1 - y0, x1 - x0), dirt, rng)
    img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - a) + tex * a
    if stakes:
        im = Image.fromarray(img[y0:y1, x0:x1].astype(np.uint8)); dr = ImageDraw.Draw(im)
        for sx, sy in [(-0.8, 0.0), (0.0, -0.75), (0.8, 0.1), (0.05, 0.8)]:
            px, py = cx + sx * rx - x0, cy + sy * ry - y0
            dr.line([(px, py), (px, py - 11)], fill=(70, 46, 28), width=3)
            dr.line([(px, py - 11), (px, py - 14)], fill=(205, 160, 90), width=3)
        img[y0:y1, x0:x1] = np.asarray(im).astype(float)


def segment(img, roi, rule):
    m = raster(img.shape[:2], roi)
    for ex in rule.get("exclude", []): m &= ~raster(img.shape[:2], ex)
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    mx, mn = img.max(-1), img.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1)
    v = mx / 255
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    ok = (hue >= rule["hue"][0]) & (hue <= rule["hue"][1]) & (v >= rule["v"][0]) & (v <= rule["v"][1]) & (sat >= rule.get("sat", [0, 1])[0]) & (sat <= rule.get("sat", [0, 1])[1])
    s = m & ok
    s = nd.binary_closing(s, iterations=rule.get("close", 3)) & m
    s = nd.binary_fill_holes(s)
    s = nd.binary_opening(s, iterations=1)
    lab, n = nd.label(s)
    if n:
        sizes = nd.sum(s, lab, range(1, n + 1)); s = np.isin(lab, 1 + np.where(sizes > rule.get("min", 400))[0])
    return nd.binary_dilation(s, iterations=rule.get("grow", 3)) & m


def main(cfgp):
    cfg = json.loads(Path(cfgp).read_text())
    global WATER_PCT
    WATER_PCT = cfg.get("water_pct", 55)
    built = np.asarray(Image.open(ROOT / "art" / "incoming" / f"{cfg['built']}.webp").convert("RGB")).astype(float)
    H, W = built.shape[:2]
    rng = np.random.default_rng(cfg.get("seed", 1))
    ex = {k: [built[y0:y1, x0:x1] for x0, y0, x1, y1 in v] for k, v in cfg["samples"].items()}
    masks, pieces = {}, []
    for name, spec in cfg["buildings"].items():
        m = np.zeros((H, W), bool)
        for p in spec.get("polys", []):
            pm = raster((H, W), p["poly"])
            if spec.get("grow", cfg.get("grow", 0)): pm = nd.binary_dilation(pm, iterations=spec.get("grow", cfg.get("grow", 0)))
            m |= pm
            pieces.append((name, pm, p.get("fill", "grass"), p.get("sample")))
        for p in spec.get("shore", []):  # a rim of beach round a piece of water, on the land side only
            pm = raster((H, W), p["poly"])
            pm = nd.binary_dilation(pm, iterations=spec.get("grow", cfg.get("grow", 0)))
            wat = (hue_of(built) > 185) & (hue_of(built) < 230)
            band = nd.binary_dilation(pm, iterations=p.get("width", 18)) & ~pm
            band &= ~nd.binary_opening(wat, iterations=2)
            pieces.append((name, band, "shore", None)); m |= band
        for s in spec.get("seg", []):
            sm = segment(built, s["roi"], s["rule"]); m |= sm
            pieces.append((name, sm, s.get("fill", "grass"), None))
        masks[name] = m
        if spec.get("wall_patches"):  # stretches of wall hidden behind other buildings: copied from clear stretches
            src = built.copy(); added = np.zeros((H, W), bool)
            wall = nd.binary_dilation(m, iterations=2)
            for wp in spec["wall_patches"]:
                x0, y0, x1, y1 = wp["src"]; piece = built[y0:y1, x0:x1]; pm = wall[y0:y1, x0:x1]
                for dx, dy in wp["tiles"]:
                    ty0, tx0 = y0 + dy, x0 + dx
                    sy0, sx0 = max(0, -ty0), max(0, -tx0)
                    ey, ex_ = min(y1 - y0, H - ty0), min(x1 - x0, W - tx0)
                    sl_d = (slice(ty0 + sy0, ty0 + ey), slice(tx0 + sx0, tx0 + ex_)); sl_s = (slice(sy0, ey), slice(sx0, ex_))
                    sub = pm[sl_s] & ~m[sl_d] & ~added[sl_d]  # only where no wall shows already
                    src[sl_d][sub] = piece[sl_s][sub]; added[sl_d] |= sub
            masks[name] = m | added
            sid = spec["source"]
            Image.fromarray(src.astype(np.uint8)).save(ROOT / "art" / "incoming" / f"{sid}.webp", "WEBP", quality=92)
    allm = np.zeros((H, W), bool)
    for m in masks.values(): allm |= m
    free = ~allm
    out = built.copy()
    for name, pm, kind, sample in sorted(pieces, key=lambda t: {"grass": 0, "forest": 0, "gravel": 0, "water": 1, "shore": 2}.get(t[2], 0)):
        if pm.sum() == 0: print("empty", name); continue
        fill_piece(out, pm, free, ex[sample or kind], rng, kind=kind)
        free = free | pm  # later pieces may take their ring colour from this one
    for name, spec in cfg["buildings"].items():
        for cx, cy, rx, ry in spec.get("plots", []):
            plot(out, cx, cy, rx, ry, ex["dirt"], rng)
    for pt in cfg.get("patches", []):  # re-painted stretches (Studio edit of a crop), kept only inside a building's mask
        x0, y0, x1, y1 = pt["crop"]
        src = np.asarray(Image.open(pt["src"]).convert("RGB").resize((x1 - x0, y1 - y0), Image.LANCZOS)).astype(float)
        m = masks[pt["building"]][y0:y1, x0:x1].copy()
        if "x_max" in pt: m[:, max(0, pt["x_max"] - x0):] = False
        a = np.clip(nd.distance_transform_edt(m) / pt.get("feather", 8), 0, 1)[..., None]
        out[y0:y1, x0:x1] = out[y0:y1, x0:x1] * (1 - a) + src * a
    for fx in cfg.get("after", []):  # small touch-ups once the patches are in
        fill_piece(out, nd.binary_dilation(raster((H, W), fx["poly"]), iterations=3), np.ones((H, W), bool), ex[fx.get("fill", "grass")], rng, kind=fx.get("fill", "grass"))
    empty_id = cfg["empty"]
    Image.fromarray(out.astype(np.uint8)).save(ROOT / "art" / "incoming" / f"{empty_id}.webp", "WEBP", quality=92)
    mdir = ROOT / "art" / "towns" / "masks" / cfg["name"]; mdir.mkdir(parents=True, exist_ok=True)
    tl = {"name": cfg["name"], "built": cfg["built"], "empty": empty_id, "buildings": {}, "draw_order": cfg["draw_order"], "upgrades": {}}
    for name, m in masks.items():
        Image.fromarray((m * 255).astype(np.uint8)).save(mdir / f"{name}.png")
        tl["buildings"][name] = {"mask": f"art/towns/masks/{cfg['name']}/{name}.png"}
        if cfg["buildings"][name].get("source"):
            tl["buildings"][name].update(source=cfg["buildings"][name]["source"], overlap=True)
    for name, up in cfg.get("upgrades", {}).items():
        tl["upgrades"][name] = dict(up)
    (ROOT / "art" / "towns" / f"{cfg['name']}.json").write_text(json.dumps(tl, indent=1))
    print("wrote", empty_id, "and", cfg["name"] + ".json")


if __name__ == "__main__":
    main(sys.argv[1])
