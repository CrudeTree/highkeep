"""The city view: the ground a town stands on, and its walls at three stages of grandeur.

The ground is one big opaque picture. The walls are transparent layers that line
up with it: a "back" layer drawn before the buildings and a "front" layer drawn
after them, so the town sits inside its walls.
"""
import math
import random

from mathutils import Vector

from kit import (M, ball, barrel, beam, box, bush, crate, cyl, fence, flag, local, logs, merlons_line, mesh, pine, prism,
                 rock, roof, sack, tower, tree, wheel)
from models import PI, gatehouse, model

# Measured in plots from the middle of the Keep: +u runs to the lower right, +v to the lower left.
WALL, DIAG, FIELD = 3.9, 5.2, 5.45
TOWN = [(c - 2.5, r - 2.5) for r in range(6) for c in range(6)
        if not (c in (2, 3) and r in (2, 3)) and abs(c - 2.5) + abs(r - 2.5) <= 3.5]
FIELDS = ([(u, FIELD) for u in (-1.15, 0.0, 1.15)] + [(FIELD, v) for v in (1.15, 0.0, -1.15)]
          + [(-FIELD, v) for v in (1.15, 0.0, -1.15)] + [(u, -FIELD) for u in (-1.15, 0.0, 1.15)])
GATE = (DIAG / 2, DIAG / 2)
CITY_FRAME = (15.0, 15.0, 7.8125, 9.0625)
WALL_FRAME = (10.0, 11.4, 6.1, 7.7)
LAYOUT = {'town': TOWN, 'fields': FIELDS, 'gate': GATE, 'wall': WALL, 'diag': DIAG}
S36 = math.sin(math.radians(36.0))


def gw(u, v):
    return 2.0 * u, -2.0 * v


def from_screen(sx, sy):
    """Picture position in pixels (right, down) from the middle of the Keep -> plots."""
    a, b = sx / (2 * math.sqrt(2) * 96), sy / (2 * math.sqrt(2) * 96 * S36)
    return a + b, b - a


def octagon(extra=0.0, cells=False):
    """The wall line pushed outward by `extra` Blender units."""
    w, d = WALL + extra / 2, DIAG + extra / math.sqrt(2)
    pts = ((-(d - w), -w), (d - w, -w), (w, -(d - w)), (w, d - w), (d - w, w), (-(d - w), w), (-w, d - w), (-w, -(d - w)))
    return list(pts) if cells else [gw(u, v) for u, v in pts]


def _zone(u, v, front, back, side):
    """True inside the wall line grown by so many plots: (straight, slanted) for front and back, and the sides."""
    return (u - WALL < front[0] and v - WALL < front[0] and -u - WALL < back[0] and -v - WALL < back[0]
            and u + v - DIAG < front[1] and -(u + v) - DIAG < back[1] and abs(u - v) - DIAG < side)


SPOTS = []      # (x, y, radius) of things already standing outside the walls


def _clear(x, y, tall=True):
    """True where scenery can stand without getting in the way of the town, the fields or the road."""
    u, v = x / 2, -y / 2
    if tall and _zone(u, v, (2.0, 3.3), (1.2, 1.6), 1.9):       # anything tall in front of a wall would be drawn under it
        return False
    if not tall and _zone(u, v, (1.0, 1.4), (1.0, 1.4), 1.4):
        return False
    for fu, fv in FIELDS:
        du, dv = u - fu, v - fv
        reach = 1.0 if tall else 0.62
        if abs(du) < reach and abs(dv) < reach:
            return False
        if tall and 0 < du + dv < 3.2 and abs(du - dv) < 1.9:    # the same goes for what gets built on a field
            return False
    if u + v > 0 and abs(u - v) < (1.3 if tall else 0.8):         # the road out of the gate
        return False
    return all(math.hypot(x - sx, y - sy) > r + (0.5 if tall else 0.1) for sx, sy, r in SPOTS)


def _visible(x, y, margin=0.0):
    sx, sy = (x + y) * 0.7071, (y - x) * 0.7071 * S36
    return abs(sx) < 15.4 + margin and -9.6 - margin < sy < 9.4 + margin


def sheep(at, rz=0.0):
    P = local(at, rz)
    ball(0.13, P(0, 0, 0.19), M.wool, s=(1.3, 0.9, 0.85), sub=2, jitter=0.06, rz=rz)
    ball(0.055, P(0.17, 0, 0.24), M.dark, s=(1.2, 0.9, 0.9), sub=1, rz=rz)
    for x in (-0.08, 0.08):
        for y in (-0.05, 0.05):
            cyl(0.014, 0.1, P(x, y, 0), M.dark, seg=6)


def flowers(at, rnd, mat, spread=0.4):
    at = Vector(at)
    for _ in range(rnd.randint(5, 9)):
        ball(0.045, at + Vector((rnd.uniform(-spread, spread), rnd.uniform(-spread, spread), 0.035)), mat, sub=1)


def well(at):
    at = Vector(at)
    cyl(0.26, 0.24, at, M.stone_r, seg=18)
    cyl(0.2, 0.02, at + Vector((0, 0, 0.23)), M.water_deep, seg=18)
    for x in (-0.25, 0.25):
        box(0.05, 0.05, 0.62, at + Vector((x, 0, 0)), M.timber, bevel=0.008)
    roof(0.7, 0.5, 0.2, at + Vector((0, 0, 0.6)), M.roof_brown, axis='x')
    beam(at + Vector((-0.25, 0, 0.5)), at + Vector((0.25, 0, 0.5)), 0.02, M.wood_dark, square=False)


def cart(at, rz=0.0, load=None):
    P = local(at, rz)
    box(0.56, 0.32, 0.06, P(0, 0, 0.14), M.wood_h, rz=rz, bevel=0.01)
    for y in (-0.16, 0.16):
        box(0.56, 0.03, 0.12, P(0, y, 0.19), M.wood, rz=rz, bevel=0.006)
    box(0.03, 0.32, 0.12, P(-0.27, 0, 0.19), M.wood, rz=rz, bevel=0.006)
    for y in (-0.2, 0.2):
        wheel(P(0.0, y, 0), 0.13, rz=rz + PI / 2)
    for y in (-0.1, 0.1):
        beam(P(0.28, y, 0.16), P(0.66, y, 0.07), 0.014, M.wood_dark)
    if load == 'hay':
        ball(0.2, P(-0.02, 0, 0.3), M.hay, s=(1.25, 0.75, 0.6), sub=2, jitter=0.08)
    elif load == 'sacks':
        for x, y in ((-0.14, -0.06), (0.06, 0.06), (0.12, -0.07)):
            sack(P(x, y, 0.2), 0.075)


def haystack(at, r=0.26):
    at = Vector(at)
    cyl(r, r * 0.9, at, M.hay, r2=r * 0.92, seg=14)
    cyl(r * 0.98, r * 0.85, at + Vector((0, 0, r * 0.88)), M.hay, r2=0.03, seg=14)


def signpost(at, rz=0.0):
    P = local(at, rz)
    box(0.045, 0.045, 0.52, P(0, 0, 0), M.wood_dark, bevel=0.006)
    box(0.3, 0.02, 0.09, P(0.1, -0.02, 0.38), M.wood_light, rz=rz, bevel=0.006)
    box(0.26, 0.02, 0.08, P(-0.09, -0.02, 0.26), M.wood_light, rz=rz, bevel=0.006)


# Grass in the four corners of the town that no plot uses (drawn for the front corner, mirrored for the others).
GREEN = ((2.08, 1.08), (3.05, 1.08), (3.05, 1.7), (1.7, 3.05), (1.08, 3.05), (1.08, 2.08), (2.08, 2.08))


@model('city', 'c', CITY_FRAME, kind='scene')
def city():
    rnd = random.Random(11)
    del SPOTS[:]
    box(170, 170, 0.2, (0, 0, -0.2), M.meadow, bevel=0)
    prism(octagon(1.8), 0.012, mat=M.road)
    prism(octagon(-0.25), 0.022, mat=M.yard)
    for su, sv in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        prism([gw(su * u, sv * v) for u, v in GREEN], 0.03, mat=M.grass)
    for u, v in TOWN:
        x, y = gw(u, v)
        box(1.76, 1.76, 0.04, (x, y, 0.014), M.cobble, bevel=0.014)
    box(3.9, 3.9, 0.05, (0, 0, 0.014), M.flagstone, bevel=0.016)
    for u, v in FIELDS:
        x, y = gw(u, v)
        box(1.84, 1.84, 0.025, (x, y, 0), M.plot, bevel=0.01)
        for cx in (-0.88, 0.88):
            for cy in (-0.88, 0.88):
                box(0.07, 0.07, 0.17, (x + cx, y + cy, 0), M.wood_dark, bevel=0.008)
    gx, gy = gw(*GATE)
    box(34.0, 1.45, 0.016, (gx + 17.2 * 0.7071, gy - 17.2 * 0.7071, 0), M.road, rz=-PI / 4, bevel=0)

    # ---- inside the walls: the right-hand corner
    z = 0.03
    well((*gw(2.5, -1.55), z))
    tree((*gw(1.55, -2.5), z), 1.25, seed=4)
    tree((*gw(2.45, -2.3), z), 1.05, seed=9, mat=M.leaf_light)
    bush((*gw(2.15, -2.75), z), 0.2, seed=2)
    flowers((*gw(2.85, -1.35), z), rnd, M.fl_yellow, 0.25)
    flowers((*gw(1.3, -2.8), z), rnd, M.fl_white, 0.25)
    # the left-hand corner: a working yard
    logs((*gw(-1.55, 2.5), z), 3, 0.7, 0.075, rz=PI / 4)
    for u, v in ((-2.42, 1.42), (-2.62, 1.52), (-2.5, 1.68)):
        barrel((*gw(u, v), z))
    crate((*gw(-2.3, 1.75), z), 0.2, 0.4)
    crate((*gw(-2.72, 1.3), z), 0.17, 0.1)
    haystack((*gw(-2.2, 2.35), z))
    haystack((*gw(-2.45, 2.15), z), 0.21)
    tree((*gw(-2.85, 1.85), z), 1.0, seed=7)
    cart((*gw(-1.4, 2.82), z), rz=0.5, load='hay')
    # the far corner: an orchard
    for k, (u, v) in enumerate(((-2.55, -1.35), (-1.35, -2.55), (-1.9, -2.2), (-2.3, -1.85), (-2.9, -1.15), (-1.15, -2.9))):
        tree((*gw(u, v), z), 0.82 + 0.07 * (k % 3), seed=20 + k, mat=M.leaf if k % 2 else M.leaf_light, mat2=M.leaf_autumn if k == 2 else None)
    # the near corner, just inside the gate: kept low so nothing hides behind the wall
    flowers((*gw(2.65, 1.3), z), rnd, M.fl_red, 0.3)
    flowers((*gw(1.3, 2.65), z), rnd, M.fl_violet, 0.3)
    flowers((*gw(2.3, 1.75), z), rnd, M.fl_white, 0.25)
    flowers((*gw(1.75, 2.3), z), rnd, M.fl_yellow, 0.25)
    bush((*gw(2.9, 1.25), z), 0.15, seed=5)
    bush((*gw(1.25, 2.9), z), 0.15, seed=6)

    # ---- outside: a pond and a sheep pen flank the road
    px, py = gw(*from_screen(-262, 648))
    SPOTS.append((px, py, 1.9))
    cyl(1.62, 0.012, (px, py, 0), M.sand, seg=40)
    ball(1.46, (px, py, 0.006), M.water, s=(1, 1, 0.006), sub=4)
    for a in range(11):
        ang = a * 0.571 + 0.3
        rx, ry = px + math.cos(ang) * 1.5, py + math.sin(ang) * 1.5
        if a % 3 == 0:
            rock((rx, ry, 0), 0.2, seed=a)
        else:
            for k in range(5):
                cyl(0.018, rnd.uniform(0.3, 0.55), (rx + rnd.uniform(-0.2, 0.2), ry + rnd.uniform(-0.2, 0.2), 0), M.reed, r2=0.0, seg=5)
    for a in range(3):
        cyl(0.13, 0.012, (px + math.cos(a * 2.2) * 0.7, py + math.sin(a * 2.2) * 0.8, 0.016), M.leaf_light, seg=10)
    sx, sy = gw(*from_screen(250, 652))
    SPOTS.append((sx, sy, 1.9))
    for p0, p1 in (((-1.1, -0.8), (1.1, -0.8)), ((1.1, -0.8), (1.1, 0.8)), ((1.1, 0.8), (-1.1, 0.8)), ((-1.1, 0.8), (-1.1, -0.8))):
        fence((sx + p0[0], sy + p0[1], 0), (sx + p1[0], sy + p1[1], 0), h=0.2)
    for k in range(6):
        sheep((sx + rnd.uniform(-0.85, 0.85), sy + rnd.uniform(-0.55, 0.55), 0), rnd.uniform(0, 6.28))
    haystack((sx + 1.5, sy + 0.3, 0), 0.24)
    signpost((gx + 2.9, gy - 1.5, 0), rz=PI / 4)
    cart((gx + 4.1, gy - 3.6, 0.016), rz=-PI / 4 + 0.12, load='sacks')
    # standing stones on the rise behind the town
    cx, cy = gw(*from_screen(0, -752))
    SPOTS.append((cx, cy, 1.5))
    for a in range(7):
        ang = a / 7 * 2 * PI
        rock((cx + math.cos(ang) * 1.0, cy + math.sin(ang) * 1.0, 0), 0.24, seed=60 + a, mat=M.rock, s=(0.8, 0.8, 2.6))

    # ---- woodland, thickening toward the edges of the picture
    step = 1.5
    n = int(36 / step)
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            x, y = i * step + rnd.uniform(-0.6, 0.6), j * step + rnd.uniform(-0.6, 0.6)
            if not _visible(x, y, 1.5) or not _clear(x, y):
                continue
            sx_, sy_ = (x + y) * 0.7071 * 96, -(y - x) * 0.7071 * S36 * 96
            e = max(abs(sx_) / 1100.0, abs(sy_ + 20) / 640.0)
            if rnd.random() > min(0.85, max(0.045, (e - 0.86) * 2.2)):
                continue
            kind, size = rnd.random() + 0.22 * math.sin(x * 0.21 + 1.3) * math.cos(y * 0.17), rnd.uniform(1.15, 1.9)
            if kind < 0.56:
                pine((x, y, 0), size, seed=rnd.randint(0, 999))
            else:
                leaf = M.leaf_autumn if kind > 0.95 else M.leaf_light if kind > 0.8 else M.leaf
                tree((x, y, 0), size * 0.92, seed=rnd.randint(0, 999), mat=leaf)
    for _ in range(120):
        x, y = rnd.uniform(-34, 34), rnd.uniform(-34, 34)
        if _visible(x, y) and _clear(x, y, tall=False):
            bush((x, y, 0), rnd.uniform(0.14, 0.27), seed=rnd.randint(0, 999), mat=rnd.choice((M.leaf, M.leaf_light, M.grass_dark)))
    for _ in range(80):
        x, y = rnd.uniform(-34, 34), rnd.uniform(-34, 34)
        if _visible(x, y) and _clear(x, y, tall=False):
            rock((x, y, 0), rnd.uniform(0.1, 0.32), seed=rnd.randint(0, 999))
    for _ in range(170):
        x, y = rnd.uniform(-34, 34), rnd.uniform(-34, 34)
        if _visible(x, y) and _clear(x, y, tall=False):
            flowers((x, y, 0), rnd, rnd.choice((M.fl_white, M.fl_yellow, M.fl_red, M.fl_violet)))


# The eight corners of the wall, going round clockwise on screen from the top.
RING = octagon(0.0, cells=True)
BACK = dict(edges=(7, 0, 6, 1, 5), towers=(7, 0, 1, 6))
FRONT = dict(edges=(2, 3, 4), towers=(2, 3, 4, 5))
GATE_EDGE = 3


def stone_wall(a, b, h, t=0.5, mat=None, gap=0.0):
    """A curtain wall from a to b with battlements on its outer edge. gap leaves an opening in the middle."""
    mat = mat or M.stone
    a, b = Vector(a), Vector(b)
    d = b - a
    length, rz, e = d.length, math.atan2(d.y, d.x), d.normalized()
    out = Vector((d.y, -d.x, 0)).normalized()
    if out.dot((a + b) / 2) < 0:
        out = -out
    spans = [(0.0, length)] if not gap else [(0.0, length / 2 - gap / 2), (length / 2 + gap / 2, length)]
    for s0, s1 in spans:
        c = a + e * ((s0 + s1) / 2)
        box(s1 - s0, t * 1.12, 0.14, c, mat, rz=rz, bevel=0.02)
        box(s1 - s0, t, h, c, mat, rz=rz)
        box(s1 - s0, t + 0.12, 0.09, c + Vector((0, 0, h - 0.02)), mat, rz=rz, bevel=0.015)
        e0, e1 = a + e * s0 + out * (t / 2 + 0.01), a + e * s1 + out * (t / 2 + 0.01)
        merlons_line((e0.x, e0.y), (e1.x, e1.y), h + 0.07, mat, size=0.17, h=0.17)


def palisade(a, b, rnd, gap=0.0):
    a, b = Vector(a), Vector(b)
    d = b - a
    length, e = d.length, d.normalized()
    n = int(length / 0.2)
    for k in range(n + 1):
        s = k / n * length
        if gap and abs(s - length / 2) < gap / 2:
            continue
        hh = 0.9 + rnd.uniform(-0.06, 0.1)
        p = a + e * s
        cyl(0.09, hh, p, M.bark, seg=8)
        cyl(0.09, 0.17, p + Vector((0, 0, hh)), M.wood_light, r2=0.0, seg=8)
    inward = Vector((-d.y, d.x, 0)).normalized()
    if inward.dot((a + b) / 2) > 0:
        inward = -inward
    if not gap:
        beam(a + inward * 0.1 + Vector((0, 0, 0.6)), b + inward * 0.1 + Vector((0, 0, 0.6)), 0.03, M.wood_dark)


def lookout(p):
    """A small timber platform for the corners of a palisade."""
    p = Vector(p)
    for x in (-0.3, 0.3):
        for y in (-0.3, 0.3):
            box(0.09, 0.09, 1.5, p + Vector((x, y, 0)), M.timber, bevel=0.01)
    box(0.86, 0.86, 0.07, p + Vector((0, 0, 0.95)), M.wood_h, bevel=0.01)
    for x, y, sx, sy in ((0, -0.4, 0.86, 0.05), (0, 0.4, 0.86, 0.05), (0.4, 0, 0.05, 0.86), (-0.4, 0, 0.05, 0.86)):
        box(sx, sy, 0.2, p + Vector((x, y, 1.02)), M.wood, bevel=0.008)
    roof(1.08, 1.08, 0.44, p + Vector((0, 0, 1.5)), M.thatch, ridge=0)


def moat_ring(inner, outer, z, mat):
    """A flat band between two outlines set `inner` and `outer` units outside the wall."""
    a, b = octagon(inner), octagon(outer)
    pts = [(x, y, z) for x, y in a] + [(x, y, z) for x, y in b]
    mesh(pts, [(i, (i + 1) % 8, 8 + (i + 1) % 8, 8 + i) for i in range(8)], mat=mat, smooth=False)


def city_walls(tier, part):
    P = [Vector((*gw(u, v), 0.0)) for u, v in RING]
    sel, rnd = (BACK if part == 'back' else FRONT), random.Random(5)
    gate_mid = (P[GATE_EDGE] + P[GATE_EDGE + 1]) / 2
    for i in sel['edges']:
        a, b = P[i], P[(i + 1) % 8]
        if tier == 1:
            palisade(a, b, rnd, gap=1.7 if i == GATE_EDGE else 0.0)
        else:
            stone_wall(a, b, 1.1 if tier == 2 else 1.26, gap=2.3 if i == GATE_EDGE else 0.0)
    for i in sel['towers']:
        p = P[i]
        if tier == 1:
            lookout(p)
        elif tier == 2:
            tower(p.x, p.y, 0.56, 1.6, M.stone_r, n=10)
        else:
            tower(p.x, p.y, 0.58, 1.78, M.stone_r, cap=M.roof_blue_r, cap_h=0.92, n=10)
    if part == 'front':
        L = local(gate_mid, PI / 4)
        if tier == 1:
            for x in (-0.86, 0.86):
                box(0.24, 0.24, 1.55, L(x, 0, 0), M.timber, rz=PI / 4)
                cyl(0.035, 0.3, L(x, 0, 1.55), M.wood_dark, seg=6)
                cyl(0.07, 0.16, L(x, 0, 1.83), M.fire, r2=0.0, seg=7)
            box(2.1, 0.3, 0.2, L(0, 0, 1.3), M.timber, rz=PI / 4)
            box(1.5, 0.08, 1.2, L(0, 0, 0), M.wood, rz=PI / 4, bevel=0.01)
            box(0.03, 0.1, 1.2, L(0, 0, 0), M.dark, rz=PI / 4, bevel=0)
            for z in (0.3, 0.85):
                box(1.5, 0.1, 0.05, L(0, 0, z), M.iron, rz=PI / 4, bevel=0)
        else:
            h = 1.1 if tier == 2 else 1.22
            gatehouse(gate_mid, PI / 4, h, banner=M.cloth_gold, s=1.5)
            if tier == 3:
                for x in (-0.78, 0.78):
                    flag(L(x, 0, (h + 0.35) * 1.5 + 0.1), 0.85, M.cloth_gold, size=(0.46, 0.27))
                box(1.5, 1.6, 0.07, L(0, -1.15, 0.0), M.wood_h, rz=PI / 4, bevel=0.01)
                for x in (-0.72, 0.72):
                    for y in (-0.45, -1.85):
                        box(0.1, 0.1, 0.36, L(x, y, 0), M.timber, rz=PI / 4, bevel=0.01)
                    beam(L(x, -0.45, 0.3), L(x, -1.85, 0.3), 0.025, M.timber)
    if tier == 3 and part == 'back':
        moat_ring(0.5, 1.75, 0.008, M.sand)
        moat_ring(0.62, 1.63, 0.014, M.water)


for _tier in (1, 2, 3):
    for _part in ('back', 'front'):
        model('wall%d_%s' % (_tier, _part), 'c', WALL_FRAME)(lambda t=_tier, p=_part: city_walls(t, p))
