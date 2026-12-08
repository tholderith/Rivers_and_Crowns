"""Siege walls v6: English colony (en1, en2) and Wabanaki (wb1, wb2) wall slices.

Uses the v5 renderer and geometry unchanged (make_walls_v5.py: same canvas, same hex-edge polylines, same row
slicing), so the slices line up with the hex grid exactly like fr/hd. Only the models differ:

  en1  English palisade: weathered grey round logs with sharpened points, two rails, a low turf bank at the foot
  en2  English star fort (2026-12-08, to match the Star Fort on the town screen): a rampart faced with grey dry
       fieldstone, a turf top and turf parapet with gun embrasures, and a gate between two fieldstone piers with
       turf tops (row 3 stays open). Before that it was a log-faced earth rampart, which read as an earthwork.
  wb1  Wabanaki palisade: pale birch-bark-covered posts with dark bark marks, lashed with spruce root, bark sheets
       hung between the rails
  wb2  Wabanaki fortified palisade: double rank of birch posts with bark-sheet panels, a bark-planked fighting
       platform, and carved/ochre-banded gate posts

  python make_walls_v6.py <out_dir> [--sheet sheet.png]
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'v5', 'tools'))
import numpy as np
from PIL import Image
from make_walls_v5 import *          # noqa: F401,F403  (renderer, helpers, geometry)
import make_walls_v5 as v5

GREY = C(128, 114, 94)
TURF = C(104, 100, 58)
EARTH = C(132, 98, 62)
LOGBR = C(112, 92, 66)
WICKER = C(176, 138, 84)
BIRCH = C(218, 204, 168)
BIRCH_D = C(62, 50, 40)
BARKSHEET = C(196, 166, 118)
SPRUCE = C(150, 112, 70)
OCHRE = C(176, 92, 40)
BLACK = C(52, 44, 40)


def birch_post(sc, X, Y, rho, h, tip, salt, base=BIRCH, bands=(), oid=None):
    """an upright birch-bark covered post with a point: pale bark, dark lenticel dashes"""
    oid = oid or sc.new_id()
    nt = max(12, int(2 * math.pi * rho / 0.3))
    th = np.linspace(0, 2 * math.pi, nt, endpoint=False)
    z = np.arange(0, h, 0.3)
    T, Zz = np.meshgrid(th, z)
    T, Zz = T.ravel(), Zz.ravel()
    k = np.floor(T / (2 * math.pi) * 9).astype(int)
    col = np.outer(np.ones(len(T)), base) * (0.9 + 0.16 * hv(k, salt, 7))[:, None]
    zz = np.floor(Zz / 1.5).astype(int)
    dash = hv(k * 31 + zz, salt, 11) > 0.72                            # dark horizontal marks
    col[dash] = BIRCH_D * (1.0 + 0.3 * hv(k[dash], 2, salt))[:, None]
    for z0, z1, bc in bands:
        m = (Zz >= z0) & (Zz < z1)
        col[m] = bc * (0.92 + 0.1 * hv(k[m], 3, salt))[:, None]
    N = np.stack([np.cos(T), np.sin(T), np.zeros_like(T)], 1)
    sc.add(X + rho * np.cos(T), Y + rho * np.sin(T), Zz, N, col, oid)
    zt = np.arange(0, tip, 0.25)
    T2, Z2 = np.meshgrid(th, zt)
    T2, Z2 = T2.ravel(), Z2.ravel()
    r = rho * (1 - Z2 / tip)
    N2 = np.stack([np.cos(T2), np.sin(T2), np.full_like(T2, rho / tip)], 1); N2 /= np.linalg.norm(N2, axis=1)[:, None]
    col2 = np.outer(np.ones(len(T2)), base) * 0.95
    cut = Z2 > tip * 0.5
    col2[cut] = C(190, 150, 100) * (0.9 + 0.12 * hv(np.floor(T2[cut] * 3), salt, 2))[:, None]   # bare wood point
    sc.add(X + r * np.cos(T2), Y + r * np.sin(T2), h + Z2, N2, col2, oid)
    return oid


def logwork(s, z, salt, w=3.4):
    """face texture of upright logs side by side (s along the wall, z up)"""
    k = np.floor(s / w).astype(int)
    f = s / w - k
    col = np.outer(np.ones(len(s)), LOGBR) * (0.82 + 0.34 * hv(k, salt, 3))[:, None]
    col *= (0.9 + 0.2 * vnoise(k * 5, z, 3.0, salt))[:, None]
    col *= (0.82 + 0.34 * np.sin(np.clip(f, 0, 1) * math.pi))[:, None]              # each log rounded
    col[(f < 0.08) | (f > 0.94)] *= 0.55                                           # gaps between logs
    # a couple of horizontal wales (rails) lashed across
    for zr in (4.0, 11.0):
        m = np.abs(z - zr) < 0.9
        col[m] = C(88, 66, 44) * (0.9 + 0.2 * hv(k[m], 5, salt))[:, None]
    return col


def timber_rampart(sc, P, H, t, salt, gabions=True):
    """earth rampart with a log-faced outer wall, turf top and a parapet carrying wicker gabions"""
    oid = sc.new_id()
    P = np.asarray(P, float)
    Q = offset(P, t)
    u, n, L = seg_frames(P)
    s0 = 0.0
    for i in range(len(L)):
        a = np.arange(0, 1 + 1e-6, 0.3 / L[i])
        z = np.arange(0, H, 0.3)
        A_, Z_ = np.meshgrid(a, z); A_, Z_ = A_.ravel(), Z_.ravel()
        for (S, nrm, sh, sl) in ((P, n[i], 1.0, 0), (Q, -n[i], 0.86, 3)):
            p = S[i] + np.outer(A_, S[i + 1] - S[i])
            s = s0 + A_ * L[i]
            if sl == 0:
                colr = logwork(s, Z_, salt)
            else:
                colr = np.outer(0.86 + 0.2 * vnoise(s, Z_, 2.5, salt + 2), EARTH * 0.9)
            sc.add(p[:, 0], p[:, 1], Z_, np.r_[nrm, 0], colr * sh, oid)
        b = np.arange(0, 1 + 1e-6, 0.3 / t)
        A2, B2 = np.meshgrid(a, b); A2, B2 = A2.ravel(), B2.ravel()
        po = P[i] + np.outer(A2, P[i + 1] - P[i]); qi = Q[i] + np.outer(A2, Q[i + 1] - Q[i])
        p = po + (qi - po) * B2[:, None]
        sflag = s0 + A2 * L[i]
        col = np.outer(0.84 + 0.3 * vnoise(sflag, B2 * t, 2.0, salt + 5), TURF)
        col[vnoise(sflag, B2 * t, 5.0, salt + 8) > 0.62] = EARTH * 1.05
        sc.add(p[:, 0], p[:, 1], np.full(len(A2), H), (0, 0, 1), col, oid)
        # turf parapet: a raised strip along the outer 3 px of the top
        pw = 3.2
        Pp = offset(P, pw)
        for (SS_, nrm2, up_n) in ((P, n[i], 1), ):
            pass
        zs = np.arange(0, 3.6, 0.3)
        Aa, Zp = np.meshgrid(a, zs); Aa, Zp = Aa.ravel(), Zp.ravel()
        p1 = P[i] + np.outer(Aa, P[i + 1] - P[i])
        sc.add(p1[:, 0], p1[:, 1], H + Zp, np.r_[n[i] * 0.8, 0.6], np.outer(0.9 + 0.2 * vnoise(s0 + Aa * L[i], Zp, 2, salt + 9), TURF * 0.95), oid)
        b2 = np.arange(0, 1 + 1e-6, 0.3 / pw)
        A3, B3 = np.meshgrid(a, b2); A3, B3 = A3.ravel(), B3.ravel()
        pa = P[i] + np.outer(A3, P[i + 1] - P[i]); pb = Pp[i] + np.outer(A3, Pp[i + 1] - Pp[i])
        pp = pa + (pb - pa) * B3[:, None]
        sc.add(pp[:, 0], pp[:, 1], np.full(len(A3), H + 3.6), (0, 0, 1), np.outer(0.86 + 0.25 * vnoise(s0 + A3 * L[i], B3 * pw, 2.0, salt + 12), TURF * 1.08), oid)
        s0 += L[i]
    # gabions: wicker cylinders along the outer edge
    pts, uu, nn = walk(P, 6.6, start=3.0)
    for j, (p, i, s) in enumerate(pts):
        c = p - nn[i] * 1.6
        round_post(sc, c[0], c[1], 2.4, H + 2.2 + (hv(j, salt, 3) - 0.5) * 0.8, 1.2, WICKER * (0.9 + 0.2 * hv(j, salt, 4)), salt * 100 + j,
                   bands=((0.0, 0.8, WICKER * 0.8),))
    for k, (pi, qi, nrm) in enumerate(((P[0], Q[0], -np.r_[u[0], 0]), (P[-1], Q[-1], np.r_[u[-1], 0]))):
        quad(sc, np.r_[pi, 0], np.r_[qi - pi, 0], (0, 0, H), nrm,
             lambda a_, b_, k=k: np.outer(0.9 + 0.2 * vnoise(a_ + 40 * k, b_, 2.5, salt + 13), EARTH), oid)
    return Q


def timber_pier(sc, X, Y, w, H, salt, u=(0.0, 1.0)):
    """heavy square timber gate pier of squared logs, plank cap, iron-banded"""
    oid = sc.new_id()
    u = np.asarray(u, float); u /= np.linalg.norm(u); n = np.array([-u[1], u[0]])
    u3, n3 = np.r_[u, 0], np.r_[n, 0]
    base = np.array([X, Y, 0.0]) - u3 * w / 2 - n3 * w / 2
    up = np.array([0, 0, H])
    def tw(a, b):
        row = np.floor(b / 3.0).astype(int)
        col = np.outer(np.ones(len(a)), LOGBR * 1.08) * (0.8 + 0.3 * hv(row, salt, 6))[:, None]
        col *= (0.9 + 0.2 * vnoise(a * 0.7, b, 4.0, salt))[:, None]
        col[(b % 3.0) < 0.35] *= 0.55
        band = (np.abs(b - 8) < 0.7) | (np.abs(b - H + 6) < 0.7)
        col[band] = C(60, 54, 52)
        return col
    quad(sc, base + n3 * w, u3 * w, up, n3, tw, oid)
    quad(sc, base, u3 * w, up, -n3, lambda a, b: tw(a, b) * 0.86, oid)
    quad(sc, base, n3 * w, up, -u3, tw, oid)
    quad(sc, base + u3 * w, n3 * w, up, u3, tw, oid)
    cap = np.array([0, 0, 3.0]); ov = 1.6
    cb = base + up - u3 * ov - n3 * ov
    cw = w + 2 * ov
    pl = lambda a, b: np.outer(0.9 + 0.15 * vnoise(a, b, 2.0, salt + 2), C(150, 118, 78))
    quad(sc, cb + n3 * cw, u3 * cw, cap, n3, pl, oid)
    quad(sc, cb, u3 * cw, cap, -n3, pl, oid)
    quad(sc, cb, n3 * cw, cap, -u3, pl, oid)
    quad(sc, cb + u3 * cw, n3 * cw, cap, u3, pl, oid)
    quad(sc, cb + cap, u3 * cw, n3 * cw, (0, 0, 1), lambda a, b: np.outer(0.85 + 0.2 * vnoise(a, b, 1.5, salt + 4), C(160, 124, 84)), oid)
    # a short pointed finial
    round_post(sc, X, Y, 1.4, 0.1, 6.0, LOGBR, salt + 31, oid=oid) if False else None


def turf_bank(sc, P, w, h, salt):
    """a low turf bank along a polyline (sloping up toward the wall), drawn first so posts stand on it"""
    oid = sc.new_id()
    u, n, L = seg_frames(P)
    for i in range(len(L)):
        a = np.arange(0, 1 + 1e-6, 0.3 / L[i])
        b = np.arange(0, 1 + 1e-6, 0.3 / w)
        A_, B_ = np.meshgrid(a, b); A_, B_ = A_.ravel(), B_.ravel()
        p = P[i] + np.outer(A_, P[i + 1] - P[i]) + np.outer(1 - B_, n[i]) * w * 0.9 - np.outer(B_, n[i]) * 0.0
        zz = h * (B_) ** 0.8
        sflag = np.r_[0] + A_ * L[i]
        col = np.outer(0.85 + 0.3 * vnoise(sflag + 11 * i, B_ * w, 2.0, salt), TURF)
        col[vnoise(sflag, B_ * w, 4.0, salt + 3) > 0.6] = EARTH
        nr = np.stack([n[i][0] * (1 - B_) * 0.8, n[i][1] * (1 - B_) * 0.8, np.full(len(B_), 0.7)], 1)
        sc.add(p[:, 0], p[:, 1], zz, nr, col, oid)


def roof_pyramid(sc, X, Y, w, z0, hgt, salt):
    """a shingled pyramid roof on a gate pier"""
    oid = sc.new_id()
    for zt in np.arange(0, hgt, 0.3):
        f = 1 - zt / hgt
        c0 = np.array([X, Y, z0 + zt])
        for (dirv, side) in ((np.array([-1.0, 0, 0]), np.array([0, 1.0, 0])), (np.array([1.0, 0, 0]), np.array([0, 1.0, 0])),
                             (np.array([0, -1.0, 0]), np.array([1.0, 0, 0])), (np.array([0, 1.0, 0]), np.array([1.0, 0, 0]))):
            t = np.arange(-w / 2 * f, w / 2 * f + 1e-6, 0.3)
            p = c0 + np.outer(np.ones(len(t)), dirv * w / 2 * f) + np.outer(t, side)
            nn = dirv + np.array([0, 0, w / 2 / hgt]); nn /= np.linalg.norm(nn)
            col = np.outer(np.ones(len(t)), C(122, 98, 70) * (0.9 + 0.2 * hv(np.floor(zt / 1.6), salt, 3)))
            sc.add(p[:, 0], p[:, 1], p[:, 2], nn, col, oid)


FIELD = [C(128, 124, 116), C(112, 108, 102), C(140, 134, 122), C(100, 98, 94), C(122, 114, 102), C(150, 144, 132)]
FIELD_MORTAR = C(70, 64, 58)


def fieldstone(s, z, salt, course=2.8, length=4.6):
    """dry-laid grey fieldstone in face coordinates (s along the wall, z up): uneven courses, dark joints"""
    row = np.floor(z / course).astype(int)
    off = hv(row, 9, salt) * length
    sl = (s + off) / (length * (0.8 + 0.4 * hv(row, 4, salt)))
    k = np.floor(sl).astype(int)
    fs = sl - k
    fz = z / course - row
    idx = (hv(k, row, salt) * len(FIELD)).astype(int) % len(FIELD)
    col = np.stack(FIELD)[idx]
    col = col * (0.88 + 0.2 * vnoise(s, z, 1.6, salt + 1))[:, None]
    col = col * (0.9 + 0.16 * fz)[:, None]                              # each stone lit a little on top
    edge = np.minimum(np.minimum(fs, 1 - fs) * length, np.minimum(fz, 1 - fz) * course)
    col[edge < 0.42] = FIELD_MORTAR * (0.9 + 0.2 * hv(k[edge < 0.42], row[edge < 0.42], salt))[:, None]
    return col


def stone_rampart(sc, P, H, t, salt):
    """a rampart faced with fieldstone on both sides, a turf top and a turf parapet along the outer edge, cut by
    gun embrasures, like the town screen's Star Fort"""
    oid = sc.new_id()
    P = np.asarray(P, float)
    Q = offset(P, t)
    u, n, L = seg_frames(P)
    s0 = 0.0
    pw, ph = 3.4, 3.2
    Pp = offset(P, pw)
    for i in range(len(L)):
        a = np.arange(0, 1 + 1e-6, 0.3 / L[i])
        z = np.arange(0, H, 0.3)
        A_, Z_ = np.meshgrid(a, z); A_, Z_ = A_.ravel(), Z_.ravel()
        for (S, nrm, sh, sl) in ((P, n[i], 1.0, 0), (Q, -n[i], 0.84, 3)):
            p = S[i] + np.outer(A_, S[i + 1] - S[i])
            sc.add(p[:, 0], p[:, 1], Z_, np.r_[nrm, 0], fieldstone(s0 + A_ * L[i], Z_, salt + sl) * sh, oid)
        # a dressed coping course along the top of the outer face
        zc = np.arange(H - 1.2, H, 0.3)
        Ac, Zc = np.meshgrid(a, zc); Ac, Zc = Ac.ravel(), Zc.ravel()
        pc = P[i] + np.outer(Ac, P[i + 1] - P[i])
        sc.add(pc[:, 0], pc[:, 1], Zc, np.r_[n[i], 0], np.outer(0.92 + 0.1 * vnoise(s0 + Ac * L[i], Zc, 3, salt + 6), C(154, 148, 136)), oid)
        # turf walk on top
        b = np.arange(0, 1 + 1e-6, 0.3 / t)
        A2, B2 = np.meshgrid(a, b); A2, B2 = A2.ravel(), B2.ravel()
        po = P[i] + np.outer(A2, P[i + 1] - P[i]); qi = Q[i] + np.outer(A2, Q[i + 1] - Q[i])
        p = po + (qi - po) * B2[:, None]
        sflag = s0 + A2 * L[i]
        col = np.outer(0.86 + 0.26 * vnoise(sflag, B2 * t, 2.0, salt + 5), TURF * 1.05)
        sc.add(p[:, 0], p[:, 1], np.full(len(A2), H), (0, 0, 1), col, oid)
        # turf parapet along the outer edge, with an embrasure every 9 px
        sa = s0 + a * L[i]
        keep = ((sa + 2.0) % 9.0) > 2.2
        zs = np.arange(0, ph, 0.3)
        Aa, Zp = np.meshgrid(a[keep], zs); Aa, Zp = Aa.ravel(), Zp.ravel()
        p1 = P[i] + np.outer(Aa, P[i + 1] - P[i])
        sc.add(p1[:, 0], p1[:, 1], H + Zp, np.r_[n[i] * 0.8, 0.6],
               np.outer(0.88 + 0.2 * vnoise(s0 + Aa * L[i], Zp, 2, salt + 9), TURF * 0.92), oid)
        b2 = np.arange(0, 1 + 1e-6, 0.3 / pw)
        A3, B3 = np.meshgrid(a[keep], b2); A3, B3 = A3.ravel(), B3.ravel()
        pa = P[i] + np.outer(A3, P[i + 1] - P[i]); pb = Pp[i] + np.outer(A3, Pp[i + 1] - Pp[i])
        pp = pa + (pb - pa) * B3[:, None]
        sc.add(pp[:, 0], pp[:, 1], np.full(len(A3), H + ph), (0, 0, 1),
               np.outer(0.86 + 0.25 * vnoise(s0 + A3 * L[i], B3 * pw, 2.0, salt + 12), TURF * 1.12), oid)
        s0 += L[i]
    for k, (pi, qi, nrm) in enumerate(((P[0], Q[0], -np.r_[u[0], 0]), (P[-1], Q[-1], np.r_[u[-1], 0]))):
        quad(sc, np.r_[pi, 0], np.r_[qi - pi, 0], (0, 0, H), nrm,
             lambda a_, b_, k=k: fieldstone(a_ + 40 * k, b_, salt + 11) * 0.95, oid)
    return Q


def stone_pier(sc, X, Y, w, H, salt, u=(0.0, 1.0)):
    """a square fieldstone gate pier with dressed corner stones and a turf top"""
    oid = sc.new_id()
    u = np.asarray(u, float); u /= np.linalg.norm(u); n = np.array([-u[1], u[0]])
    u3, n3 = np.r_[u, 0], np.r_[n, 0]
    base = np.array([X, Y, 0.0]) - u3 * w / 2 - n3 * w / 2
    up = np.array([0, 0, H])
    def face(a, b, sh=1.0, ww=w):
        col = fieldstone(a, b, salt, course=2.6, length=4.0)
        quoin = (a < 1.6) | (a > ww - 1.6)                              # dressed, paler corner stones
        col[quoin] = C(160, 154, 142) * (0.9 + 0.12 * ((np.floor(b[quoin] / 2.6) % 2)))[:, None]
        return col * sh
    quad(sc, base + n3 * w, u3 * w, up, n3, face, oid)
    quad(sc, base, u3 * w, up, -n3, lambda a, b: face(a, b, 0.84), oid)
    quad(sc, base, n3 * w, up, -u3, face, oid)
    quad(sc, base + u3 * w, n3 * w, up, u3, face, oid)
    quad(sc, base + up, u3 * w, n3 * w, (0, 0, 1), lambda a, b: np.outer(0.86 + 0.25 * vnoise(a, b, 2.0, salt + 5), TURF * 1.08), oid)


def build6(kind):
    sc = Scene()
    if kind == 'en1':
        for r in (1, 3, 5):
            P = bracket(r)
            turf_bank(sc, P, 6.0, 3.0, r)
            pts, u, n = walk(P, 5.2, start=2.6)
            for j, (p, i, s) in enumerate(pts):
                c = p - n[i] * 2.4
                hh = 24 + (hv(j, r, 3) - 0.5) * 3.2
                round_post(sc, c[0], c[1], 2.5, hh, 5, GREY * (0.85 + 0.3 * hv(j, r, 4)), r * 60 + j,
                           bands=((hh * 0.36, hh * 0.41, C(86, 70, 52)), ))
            for z in (7.0, 17.0):
                rail_along(sc, P, 0.9, z, 1.2, C(104, 82, 58), sc.new_id())
    elif kind == 'en2':
        for P in (zig_north(), zig_south()):
            stone_rampart(sc, P, 21, 11, 2)
        g0, g1 = gate_points()
        for gx, gy, sd in ((g0[0] + 1.5, g0[1] - 4.5, 3), (g1[0] + 1.5, g1[1] + 4.5, 4)):
            stone_pier(sc, gx, gy, 12, 27, sd)
    elif kind == 'wb1':
        for r in (1, 3, 5):
            P = bracket(r)
            pts, u, n = walk(P, 4.7, start=2.4)
            for j, (p, i, s) in enumerate(pts):
                c = p - n[i] * 2.4
                hh = 23 + (hv(j, r, 3) - 0.5) * 3.0
                birch_post(sc, c[0], c[1], 2.3, hh, 5.5, r * 70 + j, base=BIRCH * (0.9 + 0.18 * hv(j, r, 4)),
                           bands=((hh * 0.3, hh * 0.35, SPRUCE),))
            for z in (8.0, 17.0):
                rail_along(sc, P, 1.0, z, 1.0, SPRUCE * 0.8, sc.new_id(), lash_every=5.0)
            # bark sheets hung between the rails
            oid = sc.new_id()
            u2, n2, L2 = seg_frames(P)
            for i in range(len(L2)):
                for m0 in np.arange(1.2, L2[i] - 5.0, 9.5):
                    O = np.r_[P[i] + u2[i] * m0 + n2[i] * 0.6, 8.8]
                    E1 = np.r_[u2[i] * 6.0, 0]; E2 = np.array([0, 0, 7.4])
                    fn = lambda a_, b_, m0=m0: np.outer(0.85 + 0.3 * vnoise(a_ + m0 * 3, b_ * 2.5, 2.0, 5), BARKSHEET) * \
                        np.where((b_ % 2.0) < 0.5, 0.7, 1.0)[:, None]
                    quad(sc, O, E1, E2, np.r_[n2[i], 0], fn, oid)
    elif kind == 'wb2':
        for P in (zig_north(), zig_south()):
            for off, hgt, rho, salt in ((0.0, 31, 3.2, 7), (3.2, 29, 3.0, 8)):                # two staggered ranks
                PP = P if off == 0 else offset(P, off)
                pts, u, n = walk(PP, rho * 1.9, start=rho * 0.8 + (rho if off else 0))
                for j, (p, i, s) in enumerate(pts):
                    c = p - n[i] * (rho + (0 if off else 0))
                    hh = hgt + (hv(j, salt, 3) - 0.5) * 5.0
                    birch_post(sc, c[0], c[1], rho, hh, 6, salt * 100 + j, base=BIRCH * (0.9 + 0.18 * hv(j, salt, 4)),
                               bands=((hh * 0.26, hh * 0.31, SPRUCE), (hh * 0.7, hh * 0.75, SPRUCE)) + (((hh * 0.5, hh * 0.56, OCHRE),) if j % 6 == 2 else ()))
            # bark-planked fighting platform behind
            u, n, L = seg_frames(P)
            oid = sc.new_id()
            for i in range(len(L)):
                Qa, Qb = offset(P, 6.8), offset(P, 13.2)
                a = np.arange(0, 1 + 1e-6, 0.3 / L[i]); b = np.arange(0, 1 + 1e-6, 0.3 / 6.4)
                A2, B2 = np.meshgrid(a, b); A2, B2 = A2.ravel(), B2.ravel()
                po = Qa[i] + np.outer(A2, Qa[i + 1] - Qa[i]); qi = Qb[i] + np.outer(A2, Qb[i + 1] - Qb[i])
                p = po + (qi - po) * B2[:, None]
                sl = A2 * L[i]
                col = np.outer(np.where((sl % 3.0) < 0.6, 0.66, 0.95 + 0.1 * hv(np.floor(sl / 3), i, 9)), BARKSHEET * 0.95)
                sc.add(p[:, 0], p[:, 1], np.full(len(A2), 16.0), (0, 0, 1), col, oid)
            sup, _, _ = walk(offset(P, 12.0), 7.0, start=2.0)
            for j, (p, i, s) in enumerate(sup):
                round_post(sc, p[0], p[1], 1.2, 15.6, 0.4, SPRUCE * 0.8, 500 + j, oid=oid)
        for g, dyy in zip(gate_points(), (-3.0, 3.0)):
            birch_post(sc, g[0] - 3.4, g[1] + dyy, 4.2, 37, 7, 77, base=BIRCH * 0.95,
                       bands=((10, 12, SPRUCE), (20, 23, OCHRE), (24, 25.5, BLACK), (26.5, 29, OCHRE)))
    return sc.render()


ROWS6 = {'en1': [1, 3, 5], 'wb1': [1, 3, 5], 'en2': list(range(7)), 'wb2': list(range(7))}


def run6(out_dir, sheet=None, kinds=None):
    os.makedirs(out_dir, exist_ok=True)
    full = []
    for kind, rows in ROWS6.items():
        if kinds and kind not in kinds:
            continue
        rgba, foot = build6(kind)
        for f in os.listdir(out_dir):
            if f.startswith(kind + '-r'):
                os.remove(os.path.join(out_dir, f))
        for r, im in slices(rgba, foot, rows).items():
            im.save(os.path.join(out_dir, f'{kind}-r{r}.webp'), lossless=True, quality=100, method=4)
        full.append(Image.fromarray(rgba).resize((CW * 4, CHT * 4), Image.NEAREST))
    if sheet:
        s = Image.new('RGBA', (sum(i.width for i in full) + 10 * len(full), full[0].height), (90, 80, 60, 255))
        x = 0
        for i in full:
            s.alpha_composite(i, (x, 0)); x += i.width + 10
        s.save(sheet)


if __name__ == '__main__':
    a = sys.argv
    run6(a[1], a[a.index('--sheet') + 1] if '--sheet' in a else None)
    print('done')
