"""Siege walls v5: small 3D models built on the attackers' edge of hex column 8, splat-rendered to pixel art.

Why v5: the wall hexes are cover hexes that defenders stand IN. So the wall must not run through the hex centres
(it would cut through the unit) or down a straight line (even-row units would stand outside it). It follows the
boundary between column 7 (attackers) and column 8 (the works), a little inside column 8, so every defender
stands behind a parapet on their attackers' side:

  walls 1  (rows 1, 3, 5)   a "<" bracket on the west side of each hex: NW edge, W edge, SW edge
  walls 2  (rows 0-2, 4-6)  one zigzag wall along the west edges, open at row 3 (the gate is that hex's W edge)

Projection matches the battle art: ground is drawn top-down (regular hexes), things stand straight up the screen;
a small lean (camera a little to the west) shows a sliver of the west face of north-south segments.
screen x = X + LEAN*Z, screen y = Y - Z, depth toward the camera = -LEAN*X + Y + Z.

Canvas: battle screen coordinates in art px (ap = 2 game px), x from wall line - 100 game px. Every pixel records
its ground ("foot") y, which decides which row's slice owns it.

  python make_walls_v5.py <out_dir> [--sheet <png>]
"""
import math, os, sys
import numpy as np
from PIL import Image

A = 2
CW, CHT = 80, 450
WALL_X = 50.0                      # wall line (between col-8 even and odd centres), canvas ap; = game dx -100
BAND, BLEED, SHAD = 24, 42, 6
SS = 4
HWa = math.sqrt(3) * 64 / A        # hex width, ap
RH = 64 / A                        # hex radius, ap
LEAN = 0.12
EPS = 3.0                          # inset into column 8
OUT = np.array([40, 30, 30], float)
_L = np.array([-0.6, 0.45, 0.66]); LIGHT = _L / np.linalg.norm(_L)

cx = lambda r: WALL_X - HWa / 4 if r % 2 == 0 else WALL_X + HWa / 4
cy = lambda r: (222 + 96 * r) / A


# ------------------------------------------------------------ hashing / noise (vectorised)
def hv(a, b, salt=0):
    a = np.asarray(a, np.int64).astype(np.uint64); b = np.asarray(b, np.int64).astype(np.uint64)
    M = np.uint64(0xFFFFFFFF)
    n = (a * np.uint64(374761393) + b * np.uint64(668265263) + np.uint64(salt * 2654435761 & 0xFFFFFFFF)) & M
    n = ((n ^ (n >> np.uint64(13))) * np.uint64(1274126177)) & M
    return ((n ^ (n >> np.uint64(16))) & np.uint64(0xFFFF)).astype(float) / 65535.0


def vnoise(x, y, scale, salt=0):
    fx, fy = np.asarray(x, float) / scale, np.asarray(y, float) / scale
    x0, y0 = np.floor(fx), np.floor(fy)
    tx, ty = fx - x0, fy - y0
    tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
    a, b = hv(x0, y0, salt), hv(x0 + 1, y0, salt)
    c, d = hv(x0, y0 + 1, salt), hv(x0 + 1, y0 + 1, salt)
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def C(*rgb):
    return np.array(rgb, float)


# ------------------------------------------------------------ the splat renderer
class Scene:
    def __init__(self):
        self.parts = []
        self.next_id = 1

    def new_id(self):
        self.next_id += 1
        return self.next_id

    def add(self, X, Y, Z, N, col, oid, lit=True):
        """points (X,Y,Z) with normals N (n,3) and base colours col (n,3); shaded here."""
        X, Y, Z = (np.asarray(v, float).ravel() for v in (X, Y, Z))
        N = np.asarray(N, float).reshape(-1, 3)
        if len(N) == 1:
            N = np.repeat(N, len(X), 0)
        col = np.asarray(col, float).reshape(-1, 3)
        if len(col) == 1:
            col = np.repeat(col, len(X), 0)
        if lit:
            d = np.clip(N @ LIGHT, 0, 1)
            sh = 0.62 + 0.55 * d
            sh *= np.where(Z < 1.5, 0.72 + 0.18 * Z, 1.0)          # contact darkening at the foot
            col = col * sh[:, None]
        self.parts.append((X, Y, Z, col, np.full(len(X), oid)))

    def render(self):
        X, Y, Z, col, oid = (np.concatenate(v) for v in zip(*self.parts))
        sx, sy = X + LEAN * Z, Y - Z
        ix, iy = np.floor(sx).astype(int), np.floor(sy).astype(int)
        ok = (ix >= 0) & (ix < CW) & (iy >= 0) & (iy < CHT)
        X, Y, Z, col, oid, ix, iy = X[ok], Y[ok], Z[ok], col[ok], oid[ok], ix[ok], iy[ok]
        depth = -LEAN * X + Y + Z
        pix = iy * CW + ix
        o = np.lexsort((depth, pix))
        ps = pix[o]
        last = np.r_[ps[1:] != ps[:-1], True]
        sel = o[last]
        rgb = np.zeros((CHT * CW, 3)); dep = np.full(CHT * CW, -1e9); foot = np.full(CHT * CW, np.nan)
        ids = np.zeros(CHT * CW, int)
        rgb[pix[sel]] = col[sel]; dep[pix[sel]] = depth[sel]; foot[pix[sel]] = Y[sel]; ids[pix[sel]] = oid[sel]
        rgb, dep, foot, ids = (a.reshape(CHT, CW, *a.shape[1:]) for a in (rgb, dep, foot, ids))
        solid = ids > 0
        # outlines: silhouette, and the front object's edge where it overlaps another object
        line = np.zeros_like(solid)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nid = np.roll(np.roll(ids, dy, 0), dx, 1)
            ndep = np.roll(np.roll(dep, dy, 0), dx, 1)
            line |= solid & ((nid == 0) | ((nid != ids) & (dep > ndep + 0.5)))
        rgb[line] = rgb[line] * 0.25 + OUT * 0.75
        # cast shadow on the ground (light from the lower left, so it falls up and to the right, mostly hidden)
        k = 0.45
        shx = np.floor(X + Z * (-LIGHT[0] / LIGHT[2]) * k).astype(int)
        shy = np.floor(Y + Z * (-LIGHT[1] / LIGHT[2]) * k).astype(int)
        ok = (shx >= 0) & (shx < CW) & (shy >= 0) & (shy < CHT)
        shadow = np.zeros((CHT, CW), bool); sfoot = np.full((CHT, CW), np.nan)
        shadow[shy[ok], shx[ok]] = True; sfoot[shy[ok], shx[ok]] = Y[ok] + Z[ok] * (-LIGHT[1] / LIGHT[2]) * k
        shadow &= ~solid
        rgba = np.zeros((CHT, CW, 4), np.uint8)
        rgba[solid, :3] = np.clip(rgb[solid], 0, 255); rgba[solid, 3] = 255
        rgba[shadow] = (26, 22, 26, 78)
        foot = np.where(solid, foot, np.where(shadow, sfoot, np.nan))
        return rgba, foot


# ------------------------------------------------------------ geometry along a polyline
def seg_frames(P):
    """unit direction u and outward (west-side) normal n for each segment; polylines run north to south."""
    P = np.asarray(P, float)
    d = P[1:] - P[:-1]
    L = np.hypot(d[:, 0], d[:, 1])
    u = d / L[:, None]
    n = np.stack([-u[:, 1], u[:, 0]], 1)
    return u, n, L


def offset(P, dist):
    """polyline offset inward (against the outward normal) by dist, mitred joints."""
    P = np.asarray(P, float)
    u, n, _ = seg_frames(P)
    Q = []
    for i in range(len(P)):
        if i == 0:
            Q.append(P[0] - n[0] * dist)
        elif i == len(P) - 1:
            Q.append(P[-1] - n[-1] * dist)
        else:
            m = n[i - 1] + n[i]
            m /= np.linalg.norm(m)
            Q.append(P[i] - m * dist / max(0.35, float(m @ n[i])))
    return np.array(Q)


def walk(P, step, start=0.0):
    """points every `step` along the polyline: (point, segment index, arc length)."""
    u, n, L = seg_frames(P)
    out, s0, t = [], 0.0, start
    for i in range(len(L)):
        while t <= s0 + L[i] + 1e-6:
            out.append((np.asarray(P[i], float) + u[i] * (t - s0), i, t))
            t += step
        s0 += L[i]
    return out, u, n


# ------------------------------------------------------------ primitives
def quad(sc, O, E1, E2, Nrm, colfn, oid, step=0.33):
    """parallelogram O + a E1 + b E2 (3D); colfn(a_len, b_len) -> colours (n,3)"""
    O, E1, E2 = (np.asarray(v, float) for v in (O, E1, E2))
    l1, l2 = np.linalg.norm(E1), np.linalg.norm(E2)
    a, b = np.meshgrid(np.arange(0, l1 + 1e-6, step), np.arange(0, l2 + 1e-6, step))
    a, b = a.ravel(), b.ravel()
    p = O + np.outer(a / l1, E1) + np.outer(b / l2, E2)
    sc.add(p[:, 0], p[:, 1], p[:, 2], Nrm, colfn(a, b), oid)


def round_post(sc, X, Y, rho, h, tip, bark, salt, bands=(), oid=None):
    """an upright log with a conical point. bands: (z0, z1, colour)"""
    oid = oid or sc.new_id()
    nt = max(12, int(2 * math.pi * rho / 0.3))
    th = np.linspace(0, 2 * math.pi, nt, endpoint=False)
    z = np.arange(0, h, 0.3)
    T, Zz = np.meshgrid(th, z)
    T, Zz = T.ravel(), Zz.ravel()
    k = np.floor(T / (2 * math.pi) * 9).astype(int)
    col = np.outer(np.ones(len(T)), bark)
    col *= (0.86 + 0.22 * hv(k, salt, 7))[:, None]                     # bark strips
    col *= (0.9 + 0.2 * vnoise(k * 7, Zz, 2.5, salt))[:, None]
    for z0, z1, bc in bands:
        m = (Zz >= z0) & (Zz < z1)
        col[m] = bc * (0.92 + 0.1 * hv(k[m], 3, salt))[:, None]
    N = np.stack([np.cos(T), np.sin(T), np.zeros_like(T)], 1)
    sc.add(X + rho * np.cos(T), Y + rho * np.sin(T), Zz, N, col, oid)
    # the point
    zt = np.arange(0, tip, 0.25)
    T2, Z2 = np.meshgrid(th, zt)
    T2, Z2 = T2.ravel(), Z2.ravel()
    r = rho * (1 - Z2 / tip)
    s = rho / tip
    N2 = np.stack([np.cos(T2), np.sin(T2), np.full_like(T2, s)], 1); N2 /= np.linalg.norm(N2, axis=1)[:, None]
    col2 = np.outer(np.ones(len(T2)), bark) * 1.05
    cut = Z2 > tip * (0.55 + 0.15 * hv(salt, 1, 6))                                               # axe-cut pale wood
    col2[cut] = C(204, 170, 116) * (0.9 + 0.12 * hv(np.floor(T2[cut] * 3), salt, 2))[:, None]
    sc.add(X + r * np.cos(T2), Y + r * np.sin(T2), h + Z2, N2, col2, oid)
    return oid


def square_post(sc, X, Y, u, n, w, h, tip, wood, salt):
    """a hewn square stake aligned to the wall (faces along u and n), pyramidal point"""
    oid = sc.new_id()
    u3, n3 = np.r_[u, 0.0], np.r_[n, 0.0]
    base = np.array([X, Y, 0.0]) - u3 * w / 2 - n3 * w / 2
    up = np.array([0, 0, h])
    grain = lambda a, b: np.outer(0.9 + 0.16 * vnoise(a * 3 + salt * 17, b, 3.0, salt), wood)
    quad(sc, base + n3 * w, u3 * w, up, n3, grain, oid)                 # outer face (west side)
    quad(sc, base, u3 * w, up, -n3, grain, oid)
    quad(sc, base, n3 * w, up, -u3, grain, oid)
    quad(sc, base + u3 * w, n3 * w, up, u3, grain, oid)
    # pyramid: sample a shrinking square
    for zt in np.arange(0, tip, 0.25):
        f = 1 - zt / tip
        c0 = np.array([X, Y, h + zt])
        for (dirv, side) in ((n3, u3), (-n3, u3), (u3, n3), (-u3, n3)):
            t = np.arange(-w / 2 * f, w / 2 * f + 1e-6, 0.3)
            p = c0 + np.outer(np.ones(len(t)), dirv * w / 2 * f) + np.outer(t, side)
            nn = dirv + np.array([0, 0, w / 2 / tip]); nn /= np.linalg.norm(nn)
            col = np.outer(np.ones(len(t)), C(200, 174, 128) if zt > tip * 0.55 else wood)
            sc.add(p[:, 0], p[:, 1], p[:, 2], nn, col, oid)
    return oid


def rail_along(sc, P, off, z, rad, wood, oid, step=0.3, lash_every=None):
    """a horizontal pole following the polyline, `off` outward of the line, at height z"""
    pts, u, n = walk(P, step)
    ph = np.linspace(0, 2 * math.pi, 14, endpoint=False)
    for (p, i, s) in pts:
        c = np.r_[p + n[i] * off, z]
        nrm = np.outer(np.cos(ph), np.r_[n[i], 0]) + np.outer(np.sin(ph), [0, 0, 1])
        q = c + nrm * rad
        col = np.outer(np.ones(len(ph)), wood) * (0.9 + 0.15 * hv(int(s * 2), 1, 5))
        if lash_every and (s % lash_every) < 1.0:
            col[:] = C(196, 168, 112)
        sc.add(q[:, 0], q[:, 1], q[:, 2], nrm, col, oid)


# ------------------------------------------------------------ stone
STONE = [C(186, 166, 128), C(164, 150, 124), C(194, 170, 128), C(152, 140, 118), C(176, 154, 116), C(198, 184, 150)]
MORTAR = C(206, 190, 150)


def stonework(s, z, salt, course=3.6, length=6.5):
    """running-bond stone texture in face coordinates (s along the wall, z up)"""
    row = np.floor(z / course).astype(int)
    off = (row % 2) * length * 0.5 + hv(row, 9, salt) * 2
    k = np.floor((s + off) / length).astype(int)
    fs = (s + off) / length - k
    fz = z / course - row
    idx = (hv(k, row, salt) * len(STONE)).astype(int) % len(STONE)
    col = np.stack(STONE)[idx]
    col = col * (0.9 + 0.16 * vnoise(s, z, 2.0, salt + 1))[:, None]
    col = col * (0.94 + 0.12 * fz)[:, None]                             # each stone a little lit on top
    mort = (fs < 0.09) | (fz < 0.16)
    col[mort] = MORTAR * 0.78
    return col


def stone_wall(sc, P, H, t, salt, crenel=True, end_caps=(True, True)):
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
            sc.add(p[:, 0], p[:, 1], Z_, np.r_[nrm, 0], stonework(s0 + A_ * L[i], Z_, salt + sl) * sh, oid)
        # the top: walk of packed earth and flags between the parapet and the inner edge
        b = np.arange(0, 1 + 1e-6, 0.3 / t)
        A2, B2 = np.meshgrid(a, b); A2, B2 = A2.ravel(), B2.ravel()
        po = P[i] + np.outer(A2, P[i + 1] - P[i]); qi = Q[i] + np.outer(A2, Q[i + 1] - Q[i])
        p = po + (qi - po) * B2[:, None]
        sflag = s0 + A2 * L[i]
        col = np.outer(0.86 + 0.2 * vnoise(sflag, B2 * t, 2.5, salt + 5), C(170, 150, 112))
        col[(np.floor(sflag / 4.5) + np.floor(B2 * t / 4.5)) % 2 == 0] *= 0.93
        sc.add(p[:, 0], p[:, 1], np.full(len(A2), H), (0, 0, 1), col, oid)
        if crenel:                                                       # merlons on the outer edge
            for m0 in np.arange(1.0, L[i] - 1.0, 6.0):
                mid = oid
                O = np.r_[P[i] + u[i] * m0, H]
                E1 = np.r_[u[i] * 3.6, 0]; E2 = np.r_[-n[i] * 2.6, 0]; up = np.array([0, 0, 4.0])
                sw = lambda a_, b_, q=m0: stonework(s0 + q + a_, H + b_, salt + 7, course=2.2, length=3.6)
                quad(sc, O, E1, up, np.r_[n[i], 0], sw, mid)
                quad(sc, O + E2, E1, up, np.r_[-n[i], 0], lambda a_, b_: sw(a_, b_) * 0.86, mid)
                quad(sc, O, E2, up, np.r_[-u[i], 0], sw, mid)
                quad(sc, O + E1, E2, up, np.r_[u[i], 0], sw, mid)
                quad(sc, O + up, E1, E2, (0, 0, 1), lambda a_, b_: np.outer(np.ones(len(a_)), C(168, 152, 126)), mid)
        s0 += L[i]
    for k, (pi, qi, nrm) in enumerate(((P[0], Q[0], -np.r_[u[0], 0]), (P[-1], Q[-1], np.r_[u[-1], 0]))):
        if end_caps[k]:
            quad(sc, np.r_[pi, 0], np.r_[qi - pi, 0], (0, 0, H), nrm,
                 lambda a_, b_: stonework(a_ + 40 * k, b_, salt + 11) * 0.95, oid)
    return Q


def tower(sc, X, Y, w, H, salt, u=(0.0, 1.0)):
    """square stone tower (a gate pier), axis-aligned to u"""
    oid = sc.new_id()
    u = np.asarray(u, float); u /= np.linalg.norm(u); n = np.array([-u[1], u[0]])
    u3, n3 = np.r_[u, 0], np.r_[n, 0]
    base = np.array([X, Y, 0.0]) - u3 * w / 2 - n3 * w / 2
    up = np.array([0, 0, H])
    st = lambda a, b: stonework(a, b, salt, course=3.2, length=5.5)
    quad(sc, base + n3 * w, u3 * w, up, n3, st, oid)
    quad(sc, base, u3 * w, up, -n3, lambda a, b: st(a, b) * 0.86, oid)
    quad(sc, base, n3 * w, up, -u3, st, oid)
    quad(sc, base + u3 * w, n3 * w, up, u3, st, oid)
    quad(sc, base + up, u3 * w, n3 * w, (0, 0, 1), lambda a, b: np.outer(np.ones(len(a)), C(170, 150, 112)), oid)
    for (o, e1, e2) in ((n3 * w, u3 * w, -n3 * 2.2), (np.zeros(3), u3 * w, n3 * 2.2),
                        (np.zeros(3), n3 * w, u3 * 2.2), (u3 * w, n3 * w, -u3 * 2.2)):
        for f in (0.0, 0.62):
            mid = oid
            O = base + up + o + e1 * f
            E1 = e1 * 0.38
            hh = np.array([0, 0, 4.0])
            nrm = np.cross(E1, hh); nrm = nrm / np.linalg.norm(nrm)
            if nrm @ np.r_[(o + e1 / 2 - (u3 + n3) * w / 2)[:2], 0] < 0:
                nrm = -nrm
            quad(sc, O, E1, hh, nrm, lambda a, b: stonework(a, b + H, salt + 3, course=2.2, length=3.0), mid)
            quad(sc, O + hh, E1, e2, (0, 0, 1), lambda a, b: np.outer(np.ones(len(a)), C(170, 154, 128)), mid)
            quad(sc, O, e2, hh, np.r_[-(e1 / np.linalg.norm(e1))[:2], 0], lambda a, b: stonework(a, b, salt + 4) * 0.9, mid)
            quad(sc, O + E1, e2, hh, np.r_[(e1 / np.linalg.norm(e1))[:2], 0], lambda a, b: stonework(a, b, salt + 4) * 0.9, mid)


# ------------------------------------------------------------ the boundary polylines
def west(r):
    """west-side vertices of hex (8, r): top, upper-left, lower-left, bottom"""
    x, y = cx(r), cy(r)
    return np.array([[x, y - RH], [x - HWa / 2, y - RH / 2], [x - HWa / 2, y + RH / 2], [x, y + RH]])


def inset(P):
    P = np.array(P, float); P[:, 0] += EPS
    return P


def lerp(a, b, t):
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * t


def bracket(r, trim=0.22):
    T, UL, LL, B = west(r)
    return inset([lerp(T, UL, trim), UL, LL, lerp(B, LL, trim)])


def zig_north():
    w0, w1, w2 = west(0), west(1), west(2)
    return inset([[w0[1][0], cy(0) + 2], w0[2], w0[3], w1[2], w2[1], w2[2], w2[3]])


def zig_south():
    w4, w5, w6 = west(4), west(5), west(6)
    return inset([w4[0], w4[1], w4[2], w4[3], w5[2], w6[1], w6[2], lerp(w6[3], w6[2], 0.15)])


def gate_points():
    w3 = west(3)
    return inset([w3[1], w3[2]])          # the two ends of the opening (row 3's west edge)


# ------------------------------------------------------------ the four works
HD_BARK = C(152, 108, 64)
FR_WOOD = C(178, 140, 94)
ROPE = C(196, 170, 116)
RED, CREAM = C(170, 56, 42), C(228, 206, 156)


def palisade_round(sc, P, rho, h, hvar, tip, salt, bark, bands=(), into=0.0, shade=1.0, paint_every=0):
    pts, u, n = walk(P, rho * 1.9, start=rho * 0.8)
    for j, (p, i, s) in enumerate(pts):
        c = p - n[i] * (rho + into)
        hh = h + (hv(j, salt, 3) - 0.5) * 2 * hvar
        bk = bark * (0.9 + 0.2 * hv(j, salt, 4)) * shade
        bb = [(z0 * hh, z1 * hh, col) for (z0, z1, col) in bands]
        if paint_every and j % paint_every == 2:
            bb += [(0.56 * hh, 0.62 * hh, RED), (0.64 * hh, 0.68 * hh, CREAM)]
        round_post(sc, c[0], c[1], rho, hh, tip, bk, salt * 100 + j, bands=bb)


def build(kind):
    sc = Scene()
    if kind == 'hd1':
        for r in (1, 3, 5):
            P = bracket(r)
            palisade_round(sc, P, 2.9, 25, 2.5, 5, r, HD_BARK, bands=((0.3, 0.36, ROPE),))
            rail_along(sc, P, 0.9, 15.5, 1.0, C(120, 90, 58), sc.new_id(), lash_every=5.8)
    elif kind == 'fr1':
        for r in (1, 3, 5):
            P = bracket(r)
            pts, u, n = walk(P, 4.6, start=2.4)
            for j, (p, i, s) in enumerate(pts):
                c = p - n[i] * 2.6
                square_post(sc, c[0], c[1], u[i], n[i], 4.4, 24 + (hv(j, r, 3) - 0.5) * 1.5, 3.5,
                            FR_WOOD * (0.9 + 0.18 * hv(j, r, 4)), r * 50 + j)
            for z in (6.0, 17.0):
                rail_along(sc, P, 0.8, z, 1.1, C(132, 96, 60), sc.new_id())
    elif kind == 'fr2':
        for P, caps in ((zig_north(), (True, True)), (zig_south(), (True, True))):
            stone_wall(sc, P, 22, 9, 1)
        g0, g1 = gate_points()
        tower(sc, g0[0] + 1.5, g0[1] - 4.5, 12, 30, 3)
        tower(sc, g1[0] + 1.5, g1[1] + 4.5, 12, 30, 4)
    elif kind == 'hd2':
        for P in (zig_north(), zig_south()):
            palisade_round(sc, P, 3.4, 31, 3.0, 6, 7, HD_BARK, bands=((0.26, 0.31, ROPE), (0.7, 0.75, ROPE)),
                           paint_every=5)
            Q = offset(P, 6.4)
            # the fighting platform behind the outer row (planks across the wall)
            u, n, L = seg_frames(P)
            oid = sc.new_id()
            for i in range(len(L)):
                Qa, Qb = offset(P, 6.6), offset(P, 13.0)
                a = np.arange(0, 1 + 1e-6, 0.3 / L[i]); b = np.arange(0, 1 + 1e-6, 0.3 / 6.4)
                A2, B2 = np.meshgrid(a, b); A2, B2 = A2.ravel(), B2.ravel()
                po = Qa[i] + np.outer(A2, Qa[i + 1] - Qa[i]); qi = Qb[i] + np.outer(A2, Qb[i + 1] - Qb[i])
                p = po + (qi - po) * B2[:, None]
                sl = A2 * L[i]
                col = np.outer(np.where((sl % 3.0) < 0.6, 0.62, 0.95 + 0.1 * hv(np.floor(sl / 3), i, 9)), C(168, 132, 88))
                sc.add(p[:, 0], p[:, 1], np.full(len(A2), 16.0), (0, 0, 1), col, oid)
            sup, _, _ = walk(offset(P, 11.8), 7.0, start=2.0)                 # props under the platform's inner edge
            for j, (p, i, s) in enumerate(sup):
                round_post(sc, p[0], p[1], 1.2, 15.6, 0.4, HD_BARK * 0.8, 500 + j, oid=oid)
        for g, dyy in zip(gate_points(), (-3.0, 3.0)):
            round_post(sc, g[0] - 3.4, g[1] + dyy, 4.2, 37, 7, C(146, 104, 62), 77,
                       bands=((10, 12, ROPE), (21, 23.5, RED), (24.5, 26, CREAM), (27, 29.5, RED)))
    return sc.render()


ROWS = {'fr1': [1, 3, 5], 'hd1': [1, 3, 5], 'fr2': list(range(7)), 'hd2': list(range(7))}


def slices(rgba, foot, rows):
    big = np.kron(rgba, np.ones((SS, SS, 1), np.uint8))
    fbig = np.kron(np.nan_to_num(foot, nan=-1e9), np.ones((SS, SS)))
    res = {}
    for r in rows:
        lo, hi = cy(r) - BAND, cy(r) + BAND
        sel = (fbig >= lo) & (fbig < hi) & (big[..., 3] > 0)
        y0, y1 = int((lo - BLEED) * SS), int((hi + SHAD) * SS)
        img = np.zeros((y1 - y0, big.shape[1], 4), np.uint8)
        m = sel[y0:y1]
        img[m] = big[y0:y1][m]
        if m.any():
            res[r] = Image.fromarray(img)
    return res


def run(out_dir, sheet=None):
    os.makedirs(out_dir, exist_ok=True)
    full = []
    for kind, rows in ROWS.items():
        rgba, foot = build(kind)
        for f in os.listdir(out_dir):
            if f.startswith(kind + '-r'):
                os.remove(os.path.join(out_dir, f))
        for r, im in slices(rgba, foot, rows).items():
            im.save(os.path.join(out_dir, f'{kind}-r{r}.webp'), lossless=True, quality=100, method=4)
        full.append(Image.fromarray(rgba).resize((CW * 4, CHT * 4), Image.NEAREST))
    if sheet:
        s = Image.new('RGBA', (sum(i.width for i in full) + 30, full[0].height), (90, 80, 60, 255))
        x = 0
        for i in full:
            s.alpha_composite(i, (x, 0)); x += i.width + 10
        s.save(sheet)


if __name__ == '__main__':
    a = sys.argv
    run(a[1], a[a.index('--sheet') + 1] if '--sheet' in a else None)
    print('done')
