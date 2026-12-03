"""The world map: one big picture of the island, and a small scene for each kind of tile."""
import math
import random

from mathutils import Vector

from kit import (M, ball, barrel, beam, box, bush, campfire, crate, cyl, fence, flag, flat, local, mesh, mottled, pine, prism,
                 rock, roof, tent, tree)
from models import PI, model
from units import dome

FT = (1.75, 2.7, 1.15, 3.2)         # one map tile and whatever stands on it
MAP_N = 25                          # tiles along each side of the map
HALF = MAP_N                        # half the island's width in Blender units (a tile is 2 units)
WORLD_FRAME = (38.5, 38.5, 23.5, 23.5)
WORLD_PX = 48.0


def coast(grow, rnd, n=13, lo=0.2, hi=1.0):
    """The island's outline: the map square pushed outward by `grow`, with a ragged edge."""
    pts = []
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    size = HALF + grow
    for k in range(4):
        (ax, ay), (bx, by) = corners[k], corners[(k + 1) % 4]
        ox, oy = (ax + bx) / 2, (ay + by) / 2            # which way is out to sea from this edge
        for i in range(n):
            t = i / n
            extra = 0.0 if i == 0 else (lo + (hi - lo) * rnd.random()) * math.sin(t * PI) ** 0.5
            pts.append(((ax + (bx - ax) * t) * size + ox * extra, (ay + (by - ay) * t) * size + oy * extra))
    return pts


@model('world', 'm', WORLD_FRAME, kind='scene', px=WORLD_PX)
def world():
    rnd = random.Random(8)
    sea = mottled('sea', '#2b6f93', '#3a86a8', scale=0.12, rough=0.35, detail=2.0)
    shallows = flat('shallows', '#63b3bf', 0.3, spec=0.6)
    cliff = mottled('cliff', '#a88a5e', '#8f7450', scale=1.5)
    box(400, 400, 0.2, (0, 0, -1.0), sea, bevel=0)
    land = coast(0.35, random.Random(8))
    prism(coast(2.6, random.Random(3), hi=1.6), 0.05, (0, 0, -0.8), shallows)
    prism(coast(1.25, random.Random(4), hi=1.2), 0.3, (0, 0, -0.75), M.sand)
    prism(land, 0.49, (0, 0, -0.5), cliff)
    prism(land, 0.02, (0, 0, -0.01), M.meadow)
    for _ in range(46):                                    # rocks and sea stacks off the shore
        a = rnd.uniform(0, 2 * PI)
        x, y = math.cos(a), math.sin(a)
        k = (HALF + rnd.uniform(1.6, 4.4)) / max(abs(x), abs(y))
        rock((x * k, y * k, -0.82), rnd.uniform(0.25, 0.6), seed=rnd.randint(0, 999), mat=M.rock, s=(1, 1, rnd.uniform(0.7, 1.6)))


def _decor(rnd, n, spread=0.8, flowers=True):
    for _ in range(n):
        x, y = rnd.uniform(-spread, spread), rnd.uniform(-spread, spread)
        if flowers:
            mat = rnd.choice((M.fl_white, M.fl_yellow, M.fl_red, M.fl_violet))
            for _k in range(rnd.randint(3, 6)):
                ball(0.04, (x + rnd.uniform(-0.2, 0.2), y + rnd.uniform(-0.2, 0.2), 0.03), mat, sub=1)
        else:
            bush((x, y, 0), rnd.uniform(0.1, 0.17), seed=rnd.randint(0, 99), mat=rnd.choice((M.leaf, M.grass_dark)))


@model('t_plain1', 'm', FT)
def t_plain1():
    rnd = random.Random(1)
    _decor(rnd, 5)
    _decor(rnd, 3, flowers=False)


@model('t_plain2', 'm', FT)
def t_plain2():
    rnd = random.Random(2)
    rock((-0.3, 0.2, 0), 0.24, seed=3)
    rock((0.0, 0.05, 0), 0.15, seed=4)
    rock((0.45, -0.4, 0), 0.11, seed=5)
    _decor(rnd, 3, flowers=False)
    _decor(rnd, 2)


@model('t_plain3', 'm', FT)
def t_plain3():
    rnd = random.Random(3)
    tree((-0.15, 0.2, 0), 1.25, seed=2)
    bush((0.4, -0.3, 0), 0.16, seed=1)
    _decor(rnd, 3)


@model('t_forest', 'm', FT)
def t_forest():
    spots = ((-0.62, 0.6, 1.25, 0), (0.05, 0.66, 1.45, 0), (0.66, 0.5, 1.15, 1), (-0.74, -0.05, 1.2, 1), (-0.08, 0.05, 1.6, 0),
             (0.56, -0.12, 1.3, 0), (-0.36, -0.62, 1.1, 0), (0.28, -0.66, 1.05, 2), (0.76, -0.72, 0.9, 0))
    for i, (x, y, h, kind) in enumerate(spots):
        if kind == 0:
            pine((x, y, 0), h, seed=i)
        else:
            tree((x, y, 0), h * 0.86, seed=i, mat=M.leaf if kind == 1 else M.leaf_autumn)
    bush((-0.8, -0.72, 0), 0.14, seed=4)
    rock((0.84, 0.05, 0), 0.1, seed=2)


@model('t_hill', 'm', FT)
def t_hill():
    dome(0.86, (-0.12, 0.2, 0), M.grass, s=(1.05, 0.95, 0.62), sub=3)
    dome(0.6, (0.42, -0.28, 0), M.grass, s=(1.05, 0.95, 0.55), sub=3)
    dome(0.4, (-0.62, -0.46, 0), M.grass_dark, s=(1.0, 1.0, 0.5), sub=3)
    for x, y, z, r, seed in ((-0.4, -0.12, 0.28, 0.3, 1), (-0.05, -0.3, 0.2, 0.24, 2), (0.3, 0.1, 0.34, 0.2, 3), (0.62, -0.62, 0.08, 0.2, 4),
                             (-0.2, 0.3, 0.5, 0.17, 5), (0.78, 0.2, 0.0, 0.15, 6)):
        rock((x, y, z), r, seed=seed, mat=M.rock, s=(1.0, 1.0, 0.9))
    box(0.3, 0.22, 0.17, (0.1, -0.74, 0), M.block, rz=0.3, bevel=0.02)
    box(0.26, 0.2, 0.15, (-0.24, -0.8, 0), M.block, rz=-0.2, bevel=0.02)
    box(0.24, 0.2, 0.14, (-0.06, -0.78, 0.16), M.block, rz=0.1, bevel=0.02)
    pine((0.7, 0.62, 0), 0.8, seed=3)


def _peak(x, y, r, h, rz, snow=True, mat=None):
    cyl(r, h, (x, y, 0), mat or M.rock, r2=0.0, seg=7, rz=rz, smooth=False)
    if snow:
        cyl(r * 0.385, h * 0.37, (x, y, h * 0.64), M.snow, r2=0.0, seg=7, rz=rz, smooth=False)


@model('t_mount', 'm', (1.75, 2.7, 1.15, 3.5))
def t_mount():
    _peak(-0.05, 0.22, 0.86, 2.25, 0.3)
    _peak(0.52, -0.1, 0.6, 1.55, 1.1)
    _peak(-0.62, -0.18, 0.52, 1.25, 2.0)
    _peak(0.1, -0.5, 0.44, 0.8, 0.7, snow=False, mat=M.rock_dark)
    _peak(-0.3, 0.72, 0.5, 1.2, 1.7)
    for x, y, r, seed in ((0.66, -0.66, 0.2, 1), (-0.5, -0.7, 0.17, 2), (0.84, 0.3, 0.14, 3), (-0.86, 0.34, 0.15, 4)):
        rock((x, y, 0), r, seed=seed, mat=M.ore)
    rock((0.3, -0.82, 0), 0.12, seed=9, mat=M.rock_dark)


@model('t_lake', 'm', FT)
def t_lake():
    rnd = random.Random(6)
    blobs = ((0.0, 0.05, 0.72), (-0.42, -0.2, 0.42), (0.4, 0.3, 0.46), (0.3, -0.36, 0.36))
    for x, y, r in blobs:
        cyl(r + 0.11, 0.014, (x, y, 0), M.sand, seg=28)
    for x, y, r in blobs:
        cyl(r, 0.012, (x, y, 0.012), M.water, seg=28)
    for a in range(9):
        ang = a * 0.74 + 0.4
        rx, ry = math.cos(ang) * 0.84, math.sin(ang) * 0.8
        if a % 4 == 0:
            rock((rx, ry, 0), 0.11, seed=a)
        else:
            for _k in range(5):
                cyl(0.014, rnd.uniform(0.22, 0.42), (rx + rnd.uniform(-0.12, 0.12), ry + rnd.uniform(-0.12, 0.12), 0), M.reed, r2=0.0, seg=5)
    for x, y in ((-0.3, 0.3), (0.28, 0.42), (0.1, -0.3)):
        cyl(0.08, 0.008, (x, y, 0.026), M.leaf_light, seg=10)
    # a jetty and a little boat
    box(0.16, 0.62, 0.03, (-0.2, -0.56, 0.1), M.wood_h, bevel=0.006)
    for y in (-0.82, -0.32):
        for x in (-0.27, -0.13):
            cyl(0.02, 0.13, (x, y, 0), M.wood_dark, seg=6)
    box(0.5, 0.2, 0.09, (0.22, -0.02, 0.03), M.wood_dark, rz=0.6, bevel=0.03, taper=1.25)
    box(0.4, 0.13, 0.02, (0.22, -0.02, 0.1), M.wood_light, rz=0.6, bevel=0.0)
    tree((0.78, -0.72, 0), 0.9, seed=4, mat=M.leaf_light)


@model('t_camp', 'm', FT)
def t_camp():
    tent((-0.42, 0.42, 0), 0.36, 0.6, trim=M.cloth_red)
    tent((0.46, 0.36, 0), 0.32, 0.52, trim=M.cloth_black)
    tent((0.5, -0.42, 0), 0.28, 0.46, trim=M.cloth_red)
    campfire((-0.02, -0.12, 0), 0.12)
    flag((-0.04, 0.72, 0), 1.45, M.cloth_red, size=(0.6, 0.36), pole=0.022)
    for i in range(9):                                     # a fence of sharpened stakes facing the road
        t = i / 8
        x, y = -0.92 + 1.0 * t, -0.3 - 0.58 * t
        a, b = Vector((x, y, 0)), Vector((x - 0.14, y - 0.14, 0.4))
        beam(a, b, 0.026, M.bark, square=False)
        cyl(0.026, 0.09, b, M.wood_light, r2=0.0, seg=6, rot=(b - a).to_track_quat('Z', 'Y').to_euler())
    barrel((-0.56, -0.2, 0), 0.075, 0.18)
    crate((-0.72, 0.0, 0), 0.16, 0.3)
    crate((0.02, -0.62, 0), 0.14, 0.7)
    return {'fire': [(-0.02, -0.12, 0.12)]}


@model('t_ruin', 'm', FT)
def t_ruin():
    rnd = random.Random(9)
    cyl(0.9, 0.012, (0, 0, 0), M.ash, seg=30)
    cyl(0.5, 0.014, (0.3, 0.3, 0), M.ash, seg=20)
    for x, y, h, tilt in ((-0.46, 0.4, 0.5, 0.3), (-0.3, 0.52, 0.34, -0.4), (0.44, 0.36, 0.42, 0.2), (0.5, -0.4, 0.3, -0.35), (0.3, 0.5, 0.2, 0.5)):
        box(0.06, 0.06, h, (x, y, 0), M.dark, rot=(tilt, tilt * 0.6, 0.4), bevel=0.008)
    cyl(0.34, 0.16, (-0.4, 0.34, 0), M.stone_dark, r2=0.1, seg=9, smooth=False)
    for _ in range(9):
        ball(0.035, (rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.4), 0.03), M.ember, sub=1)
    for i in range(5):
        x, y = -0.86 + i * 0.26, -0.4 - i * 0.12
        box(0.045, 0.045, 0.1 + 0.07 * (i % 2), (x, y, 0), M.dark, rot=(0.5 - 0.2 * i, 0.2, i), bevel=0.006)
    rock((0.02, -0.1, 0), 0.1, seed=3, mat=M.rock_dark)
    rock((0.14, 0.0, 0), 0.07, seed=4, mat=M.rock_dark)
    return {'smoke': [(-0.4, 0.34, 0.2), (0.3, 0.2, 0.05)]}


def _house(x, y, w, d, h, roofmat, rz=0.0, wall=None):
    box(w, d, h, (x, y, 0), wall or M.plaster, rz=rz, bevel=0.012)
    roof(w + 0.07, d + 0.07, h * 0.75, (x, y, h), roofmat, axis='x' if w >= d else 'y', rz=rz, bevel=0.008)


def _turret(x, y, r, h, cap, z=0.0, mat=None):
    cyl(r, h, (x, y, z), mat or M.stone_r, seg=14)
    cyl(r * 1.16, 0.05, (x, y, z + h - 0.02), mat or M.stone_r, seg=14)
    cyl(r * 1.3, r * 2.4, (x, y, z + h + 0.03), cap, r2=0.0, seg=14)


def mini_city(tier, cap, banner, roofs):
    """A whole city shrunk onto one map tile. tier 1 is a stockade, 3 a great walled town."""
    if tier == 1:
        R = 0.66
        for x, y, sx, sy in ((0, -R, 2 * R, 0.07), (0, R, 2 * R, 0.07), (R, 0, 0.07, 2 * R), (-R, 0, 0.07, 2 * R)):
            box(sx, sy, 0.3, (x, y, 0), M.wood, bevel=0.01)
        for x, y in ((-R, -R), (R, -R), (R, R), (-R, R)):
            box(0.13, 0.13, 0.44, (x, y, 0), M.timber, bevel=0.012)
            roof(0.24, 0.24, 0.14, (x, y, 0.44), M.thatch, ridge=0)
        box(0.3, 0.1, 0.36, (0.1, -R, 0), M.door, bevel=0.01)
        _house(-0.2, 0.2, 0.56, 0.42, 0.34, roofs[0])
        _house(0.34, 0.3, 0.3, 0.3, 0.24, M.thatch)
        _house(0.32, -0.26, 0.34, 0.28, 0.24, M.thatch)
        _house(-0.34, -0.32, 0.28, 0.3, 0.22, M.thatch)
        flag((-0.2, 0.2, 0.55), 0.62, banner, size=(0.36, 0.2), pole=0.016)
        return
    R = 0.72 if tier == 2 else 0.82
    wh = 0.36 if tier == 2 else 0.44
    box(2 * R + 0.28, 2 * R + 0.28, 0.03, (0, 0, 0), M.road, bevel=0.01)
    for x, y, sx, sy in ((0, -R, 2 * R, 0.13), (0, R, 2 * R, 0.13), (R, 0, 0.13, 2 * R), (-R, 0, 0.13, 2 * R)):
        box(sx, sy, wh, (x, y, 0), M.stone, bevel=0.012)
        n = 7 if tier == 2 else 8
        for i in range(n):
            t = (i + 0.5) / n * 2 - 1
            px, py = (x + t * R * 0.9, y) if sx > sy else (x, y + t * R * 0.9)
            box(0.09, 0.09, 0.07, (px + (0.03 if x > 0 else -0.03 if x < 0 else 0), py + (0.03 if y > 0 else -0.03 if y < 0 else 0), wh), M.stone, bevel=0.008)
    for x, y in ((-R, -R), (R, -R), (R, R), (-R, R)):
        _turret(x, y, 0.15 if tier == 2 else 0.17, wh + (0.22 if tier == 2 else 0.34), cap)
    # gate on the side facing the road
    box(0.4, 0.2, wh + 0.14, (0.0, -R, 0), M.stone_pale, bevel=0.012)
    prism([(-0.1, 0), (0.1, 0), (0.1, 0.2), (0, 0.27), (-0.1, 0.2)], 0.03, (0.0, -R - 0.085, 0), M.door, rot=(PI / 2, 0, 0))
    if tier == 3:
        for x, y in ((-R, 0), (R, 0), (0, R)):
            _turret(x, y, 0.13, wh + 0.2, cap)
    # the keep in the middle
    kw, kh = (0.46, 0.72) if tier == 2 else (0.56, 0.95)
    box(kw, kw, kh, (0.02, 0.12, 0.03), M.stone_pale, bevel=0.015)
    box(kw + 0.08, kw + 0.08, 0.06, (0.02, 0.12, kh), M.stone_pale, bevel=0.01)
    if tier == 3:
        for dx in (-1, 1):
            for dy in (-1, 1):
                _turret(0.02 + dx * kw / 2, 0.12 + dy * kw / 2, 0.09, 0.3, cap, z=kh - 0.1, mat=M.stone_pale_r)
        roof(kw * 0.8, kw * 0.8, 0.34, (0.02, 0.12, kh + 0.06), cap, ridge=0)
    else:
        roof(kw + 0.1, kw + 0.1, 0.3, (0.02, 0.12, kh + 0.06), cap, ridge=0)
    for u, z in ((-0.1, 0.42), (0.1, 0.42)):
        box(0.045, 0.03, 0.12, (0.02 + u, 0.12 - kw / 2, z), M.glow, bevel=0.0)
        box(0.03, 0.045, 0.12, (0.02 + kw / 2, 0.12 + u, z), M.glow, bevel=0.0)
    top = kh + (0.4 if tier == 3 else 0.36)
    flag((0.02, 0.12, top), 0.5 if tier == 2 else 0.62, banner, size=(0.4, 0.22), pole=0.016)
    spots = [(-0.42, -0.36, 0.3, 0.24, 0), (0.44, -0.34, 0.26, 0.3, 1), (0.46, 0.4, 0.3, 0.24, 2), (-0.44, 0.44, 0.26, 0.26, 1)]
    if tier == 3:
        spots += [(-0.5, 0.02, 0.22, 0.26, 2), (0.5, 0.04, 0.2, 0.26, 0), (-0.14, -0.46, 0.2, 0.2, 1)]
    for x, y, w, d, k in spots:
        _house(x, y, w, d, 0.2 if tier == 2 else 0.22, roofs[k % len(roofs)])
    return


for _tier in (1, 2, 3):
    model('t_city%d' % _tier, 'm', FT)(lambda t=_tier: mini_city(t, M.roof_red_r, M.cloth_red, (M.roof_red, M.roof_brown, M.roof_green)))
    model('t_home%d' % _tier, 'm', FT)(lambda t=_tier: mini_city(t, M.roof_blue_r, M.cloth_gold, (M.roof_blue, M.roof_red, M.roof_brown)))
