# Wall layouts for the 11x7 battlefield. Each returns a list of (zkey, draw_fn) so walls and
# extra units can be depth-sorted together.
from mockup import center, place, HW, RS

LEVEL1 = [1, 3, 5]
LEVEL2 = [0, 1, 2, 4, 5, 6]


def chevron(piece, rows, wall_h, col=8, inner_shade=0.78):
    """Per-hex chevron: two half-walls from the hex centre toward the neighbouring rows' centres.
    Walls follow the zigzag of hex centres; outer faces lit, inner faces shaded."""
    items = []
    for r in rows:
        cx, cy = center(col, r)
        for dr in (-1, 1):
            nx, ny = center(col, r + dr)
            mx, my = (cx + nx) / 2, (cy + ny) / 2
            A, B = ((mx, my), (cx, cy)) if dr == 1 else ((cx, cy), (mx, my))
            # outer (attacker-facing, left) face visible when the wall rises to the right
            shade = 1.0 if B[0] > A[0] else inner_shade
            items.append((A[1], lambda cv, A=A, B=B, s=shade: place(cv, piece, A, B, wall_h, s)))
    return items


def boundary(piece, end_piece, rows, wall_h, col=8, inner_shade=0.78):
    """Walls along the attacker-facing (left) edges of each wall hex."""
    items = []
    for r in rows:
        cx, cy = center(col, r)
        top = (cx, cy - 64); ul = (cx - HW / 2, cy - 32); ll = (cx - HW / 2, cy + 32); bot = (cx, cy + 64)
        items.append((ul[1], lambda cv, A=ul, B=top: place(cv, piece, A, B, wall_h, 1.0)))
        items.append((bot[1], lambda cv, A=bot, B=ll: place(cv, piece, A, B, wall_h, inner_shade)))
        items.append((ll[1], lambda cv, A=ll, B=(ul[0] + 8, ul[1]): place(cv, end_piece, A, B, wall_h, 1.0)))
    return items


def echelon(piece, rows, wall_h, run=96, rise=56, col=8, dx=0, dy=8):
    """One diagonal wall piece per hex, rising to the right, centred on the hex."""
    items = []
    for r in rows:
        cx, cy = center(col, r)
        cx += dx; cy += dy
        A = (cx - run / 2, cy + rise / 2); B = (cx + run / 2, cy - rise / 2)
        items.append((A[1], lambda cv, A=A, B=B: place(cv, piece, A, B, wall_h, 1.0)))
    return items


def draw(canvas, items):
    for _, fn in sorted(items, key=lambda t: t[0]):
        fn(canvas)
