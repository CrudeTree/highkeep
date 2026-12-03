"""Every piece of Highkeep artwork, built from the shapes in kit.py.

Each model is a function that builds its scene around the origin. The frame is
how much room to leave around the origin on screen: (left, right, down, up).
A model may return named 3D points (chimney tops, fires) so the game can hang
animated smoke and glow on the finished picture.
"""
import math
import random

from mathutils import Vector

from kit import (M, Block, arch_outline, ball, barrel, beam, box, bush, campfire, crate, cyl, fence, flag, ladder, local,
                 logs, merlons_line, merlons_rect, merlons_round, mesh, pine, prism, rock, roof, sack, tent, tower, tree,
                 wheel)

PI = math.pi

REG = {}
F1 = (1.7, 3.6, 1.1, 3.6)       # a building on one plot
F2 = (3.0, 5.4, 1.9, 6.4)       # the keep, on four


def model(name, group, frame=F1, **extra):
    def deco(fn):
        REG[name] = dict(fn=fn, group=group, frame=frame, **extra)
        return fn
    return deco


# ============================================================ town buildings
def _keep(tier):
    """The Keep at one of its three stages: a plain stronghold, a castle, a great citadel."""
    k = tier - 1
    z0, R = 0.16, 1.32
    wall_h = (0.85, 1.15, 1.3)[k]
    tr, th, cap_h = ((0.36, 1.3, 0.0), (0.42, 1.75, 0.8), (0.47, 2.15, 1.0))[k]
    W, H = ((1.4, 1.9), (1.5, 2.7), (1.62, 3.35))[k]
    gate_h = (1.2, 1.5, 1.72)[k]
    box(3.5, 3.5, z0, (0, 0, 0), M.stone_dark, bevel=0.04)
    # curtain walls with battlements on their outer edges
    for x, y, sx, sy in ((0, -R, 2 * R, 0.32), (0, R, 2 * R, 0.32), (R, 0, 0.32, 2 * R), (-R, 0, 0.32, 2 * R)):
        box(sx, sy, wall_h, (x, y, z0), M.stone)
    e = R + 0.1
    for p0, p1 in (((-R, -e), (R, -e)), ((-R, e), (R, e)), ((e, -R), (e, R)), ((-e, -R), (-e, R))):
        merlons_line(p0, p1, z0 + wall_h, M.stone)
    for x, y in ((-R, -R), (R, -R), (R, R), (-R, R)):
        tower(x, y, tr, th, M.stone_r, cap=M.roof_blue_r if tier > 1 else None, cap_h=cap_h or 0.7, z=z0)
    # gatehouse on the front wall
    g = Block(0.95, 0.5, gate_h, (0, -R - 0.06, z0), M.stone_pale)
    g.door('front', 0, 0.44, 0.78, arch=True)
    box(1.05, 0.6, 0.12, (0, -R - 0.06, z0 + gate_h), M.stone_pale)
    merlons_rect(0, -R - 0.06, z0 + gate_h + 0.12, 1.05, 0.6, M.stone_pale, size=0.15)
    if tier > 1:
        g.banner('front', -0.33, gate_h - 0.18, 0.16, 0.5, M.cloth_gold)
        g.banner('front', 0.33, gate_h - 0.18, 0.16, 0.5, M.cloth_gold)
    box(0.7, 0.3, 0.08, (0, -R - 0.42, z0), M.stone_dark)
    # the great tower
    cx, cy = 0.05, 0.12
    d = Block(W, W, H, (cx, cy, z0), M.stone_pale, bevel=0.03)
    if tier > 1:
        box(W + 0.12, W + 0.12, 0.1, (cx, cy, z0 + H * 0.575), M.stone)
    box(W + 0.2, W + 0.2, 0.16, (cx, cy, z0 + H - 0.04), M.stone_pale)
    top = z0 + H + 0.12
    merlons_rect(cx, cy, top, W + 0.2, W + 0.2, M.stone_pale, size=0.17, h=0.17)
    rows = ((1.0,), (0.9, 1.82), (0.9, 1.75, 2.55))[k]
    for face in ('front', 'right'):
        for u in (-0.42, 0.42):
            for i, zz in enumerate(rows):
                d.slit(face, u, zz, 0.3 if i else 0.26)
        if tier > 1 or face == 'front':
            d.banner(face, 0, H - 0.2, 0.3 if tier < 3 else 0.36, 0.95 if tier > 1 else 0.7, M.cloth_gold)
    if tier == 1:
        roof(W - 0.25, W - 0.25, 0.42, (cx, cy, top), M.roof_blue, ridge=0)
        pole, fh, fsize = top + 0.4, 0.8, (0.5, 0.3)
    else:
        tw, tt = ((0.82, 0.6), (0.95, 0.85))[k - 1]
        t = Block(tw, tw, tt, (cx, cy, top), M.stone_pale)
        for face in ('front', 'right'):
            t.slit(face, 0, tt * 0.3, 0.24)
        rh = (0.8, 1.05)[k - 1]
        roof(tw + 0.22, tw + 0.22, rh, (cx, cy, top + tt - 0.02), M.roof_blue, ridge=0)
        pole, fh, fsize = top + tt + rh - 0.07, 0.95, (0.62, 0.36)
        if tier == 3:                       # corner turrets on the great tower, and gold on the spire
            o = W / 2 + 0.02
            for x, y in ((-o, -o), (o, -o), (o, o), (-o, o)):
                tower(cx + x, cy + y, 0.2, 0.62, M.stone_r, cap=M.roof_blue_r, cap_h=0.5, z=top - 0.1, slits=False)
            ball(0.09, (cx, cy, pole + 0.02), M.gold, sub=2)
            for x, y in ((-R, -R), (R, R)):          # pennants on the two side towers, clear of the great tower
                flag((x, y, z0 + th + cap_h - 0.05), 0.6, M.cloth_gold, size=(0.4, 0.24), pole=0.014)
    flag((cx, cy, pole), fh, M.cloth_gold, size=fsize)
    return {'flag': [(cx, cy, pole + fh - 0.1)]}


@model('keep', 'b', F2)
def keep():
    return _keep(2)


@model('keep1', 'b', F2)
def keep1():
    return _keep(1)


@model('keep3', 'b', (3.0, 5.4, 1.9, 7.6))
def keep3():
    return _keep(3)


@model('dwelling', 'b')
def dwelling():
    a = Block(1.0, 0.72, 0.5, (-0.28, -0.2, 0), M.plaster)
    a.timbers(posts=1)
    a.door('front', -0.24, 0.2, 0.34)
    a.window('front', 0.24, 0.17, 0.15, 0.17)
    a.window('right', 0.0, 0.17, 0.15, 0.17)
    roof(1.22, 0.98, 0.52, (-0.28, -0.2, 0.47), M.thatch)
    box(0.15, 0.15, 0.55, (-0.58, 0.0, 0.6), M.stone, bevel=0.012)
    b = Block(0.62, 0.8, 0.46, (0.5, 0.42, 0), M.plaster_w)
    b.timbers()
    b.door('front', 0.0, 0.18, 0.32)
    b.window('right', 0.0, 0.16, 0.15, 0.17)
    roof(0.82, 1.0, 0.48, (0.5, 0.42, 0.43), M.roof_red, axis='y')
    fence((-0.85, -0.78, 0), (0.05, -0.78, 0))
    fence((0.32, -0.78, 0), (0.86, -0.78, 0))
    fence((0.86, -0.78, 0), (0.86, -0.12, 0))
    barrel((0.5, -0.3, 0))
    crate((0.68, -0.48, 0), 0.15, 0.3)
    bush((-0.78, 0.55, 0), 0.17, seed=3)
    tree((-0.45, 0.72, 0), 0.95, seed=5)
    return {'smoke': [(-0.58, 0.0, 1.17)]}


@model('storehouse', 'b')
def storehouse():
    box(1.44, 1.08, 0.1, (-0.12, 0.24, 0), M.stone_dark)
    b = Block(1.32, 0.96, 0.62, (-0.12, 0.24, 0.1), M.wood)
    b.timbers(t=0.06, mid=False, posts=2)
    b.door('front', 0.0, 0.52, 0.5)
    b.panel('front', 0, 0, 0.02, 0.5, M.timber, 0.04, 0.0)
    for z in (0.12, 0.36):
        b.panel('front', 0, z, 0.52, 0.03, M.iron, 0.04, 0.0)
    roof(1.5, 1.22, 0.6, (-0.12, 0.24, 0.7), M.roof_brown, gable=M.wood)
    box(0.05, 0.2, 0.18, (0.64, 0.24, 0.82), M.dark, bevel=0.0)
    crate((0.58, -0.52, 0), 0.2, 0.2)
    crate((0.76, -0.26, 0), 0.17, -0.3)
    crate((0.6, -0.5, 0.2), 0.15, 0.5)
    barrel((0.22, -0.64, 0))
    barrel((0.03, -0.72, 0))
    barrel((0.12, -0.5, 0), 0.08, 0.19)
    sack((-0.45, -0.56, 0))
    sack((-0.63, -0.48, 0))
    sack((-0.55, -0.7, 0), 0.08)


@model('barracks', 'b')
def barracks():
    h = Block(1.35, 0.72, 0.62, (-0.18, 0.45, 0), M.stone)
    h.door('front', -0.38, 0.26, 0.44, arch=True)
    h.window('front', 0.05, 0.24, 0.14, 0.2)
    h.window('front', 0.38, 0.24, 0.14, 0.2)
    roof(1.5, 0.92, 0.5, (-0.18, 0.45, 0.6), M.roof_blue, gable=M.stone)
    t = Block(0.52, 0.52, 1.15, (0.6, 0.0, 0), M.stone)
    box(0.62, 0.62, 0.1, (0.6, 0.0, 1.13), M.stone)
    merlons_rect(0.6, 0.0, 1.23, 0.62, 0.62, M.stone, size=0.14, h=0.14)
    t.slit('front', 0, 0.62)
    t.slit('right', 0, 0.62)
    t.banner('front', 0, 1.02, 0.2, 0.42, M.cloth_red)
    flag((0.6, 0.0, 1.23), 0.62, M.cloth_red, size=(0.38, 0.22))
    # training yard
    beam((-0.62, -0.42, 0), (-0.62, -0.42, 0.42), 0.03, M.wood_dark)
    beam((-0.8, -0.42, 0.32), (-0.44, -0.42, 0.32), 0.022, M.wood_dark)
    ball(0.1, (-0.62, -0.42, 0.26), M.hay, s=(1, 0.8, 1.3))
    ball(0.065, (-0.62, -0.42, 0.46), M.hay)
    for x in (-0.22, 0.14):
        beam((x, -0.72, 0), (x, -0.72, 0.36), 0.022, M.wood_dark)
    beam((-0.26, -0.72, 0.34), (0.18, -0.72, 0.34), 0.02, M.wood_dark)
    for i, x in enumerate((-0.16, -0.04, 0.08)):
        beam((x, -0.78, 0), (x + 0.03, -0.7, 0.6), 0.011, M.wood_light, square=False)
        cyl(0.02, 0.07, (x + 0.03, -0.7, 0.6), M.steel, r2=0.0, seg=6, rot=(0.12, 0.05, 0))
    cyl(0.15, 0.04, (0.05, -0.2, 0.26), M.cloth_white, seg=18, rot=(PI / 2, 0, 0.5))
    cyl(0.09, 0.045, (0.049, -0.201, 0.26), M.cloth_red, seg=18, rot=(PI / 2, 0, 0.5))
    cyl(0.035, 0.05, (0.048, -0.202, 0.26), M.cloth_gold, seg=12, rot=(PI / 2, 0, 0.5))
    for dx in (-0.09, 0.09):
        beam((0.06 + dx, -0.16, 0), (0.06, -0.19, 0.27), 0.014, M.wood_dark)
    fence((-0.88, -0.86, 0), (-0.88, 0.0, 0))
    fence((-0.88, -0.86, 0), (-0.4, -0.86, 0))


def horse(at, rz=0.0, coat=None, s=1.0, cloth=None):
    """A toy-like horse facing along its own +X."""
    coat = coat or M.horse
    P = local(at, rz, s)
    ball(0.2 * s, P(0, 0, 0.45), coat, s=(1.5, 0.66, 0.72), rz=rz)
    if cloth is not None:
        box(0.36 * s, 0.3 * s, 0.26 * s, P(0, 0, 0.3), cloth, rz=rz, bevel=0.03)
    beam(P(0.2, 0, 0.5), P(0.37, 0, 0.78), 0.062 * s, coat, square=False)
    ball(0.085 * s, P(0.44, 0, 0.8), coat, s=(1.55, 0.78, 0.82), rz=rz)
    for y in (-0.035, 0.035):
        cyl(0.018 * s, 0.06 * s, P(0.37, y, 0.86), coat, r2=0.0, seg=6)
    beam(P(0.19, 0, 0.6), P(0.36, 0, 0.84), 0.022 * s, M.horse_dark)
    for x in (-0.2, 0.2):
        for y in (-0.085, 0.085):
            cyl(0.034 * s, 0.36 * s, P(x, y, 0), coat, r2=0.028 * s, seg=8)
            cyl(0.038 * s, 0.05 * s, P(x, y, 0), M.horse_dark, seg=8)
    beam(P(-0.3, 0, 0.5), P(-0.4, 0, 0.2), 0.028 * s, M.horse_dark, square=False)
    return P


@model('stable', 'b')
def stable():
    box(1.6, 0.08, 0.6, (-0.05, 0.78, 0), M.wood)
    for x in (-0.82, -0.3, 0.22, 0.72):
        box(0.06, 0.62, 0.5, (x, 0.46, 0), M.wood)
        box(0.075, 0.075, 0.62, (x, 0.14, 0), M.timber)
    roof(1.78, 0.92, 0.36, (-0.05, 0.44, 0.58), M.thatch)
    for x in (-0.56, -0.04, 0.47):
        ball(0.13, (x, 0.58, 0.06), M.hay, s=(1.3, 1.1, 0.7), sub=2, jitter=0.1, smooth=False)
    horse((-0.3, -0.35, 0), rz=-0.5, s=0.95)
    horse((-0.02, 0.36, 0), rz=-PI / 2, coat=M.horse_white, s=0.82)
    cyl(0.12, 0.2, (0.62, -0.25, 0.12), M.hay, seg=14, rot=(0, PI / 2, 0.5))
    cyl(0.12, 0.2, (0.45, -0.55, 0.12), M.hay, seg=14, rot=(0, PI / 2, 2.1))
    box(0.42, 0.15, 0.1, (0.35, 0.02, 0), M.wood_dark)
    box(0.36, 0.1, 0.02, (0.35, 0.02, 0.09), M.water, bevel=0.0)
    fence((-0.88, -0.84, 0), (0.88, -0.84, 0))
    fence((-0.88, -0.84, 0), (-0.88, 0.1, 0))
    fence((0.88, -0.84, 0), (0.88, 0.1, 0))


def trebuchet(at, s=1.0, rz=0.0):
    """A counterweight trebuchet that throws along its own -X."""
    P = local(at, rz, s)
    r = 0.028 * s
    for y in (-0.22, 0.22):
        beam(P(-0.5, y, 0.1), P(0.5, y, 0.1), r, M.wood_dark)
    for x in (-0.45, 0.0, 0.45):
        beam(P(x, -0.22, 0.1), P(x, 0.22, 0.1), r, M.wood_dark)
    for y in (-0.2, 0.2):
        beam(P(-0.3, y, 0.1), P(0.0, y, 0.74), r, M.wood)
        beam(P(0.3, y, 0.1), P(0.0, y, 0.74), r, M.wood)
    beam(P(0, -0.25, 0.74), P(0, 0.25, 0.74), r * 0.8, M.iron, square=False)
    beam(P(0.27, 0, 0.52), P(-0.8, 0, 1.3), r * 1.1, M.wood_light)
    box(0.24 * s, 0.22 * s, 0.2 * s, P(0.31, 0, 0.21), M.stone_dark, rz=rz)
    beam(P(0.28, 0, 0.52), P(0.31, 0, 0.4), r * 0.5, M.iron)
    beam(P(-0.8, 0, 1.3), P(-0.71, 0, 1.03), r * 0.35, M.rope, square=False)
    ball(0.055 * s, P(-0.7, 0, 0.99), M.rock, sub=1)
    for x in (-0.42, 0.42):
        for y in (-0.27, 0.27):
            wheel(P(x, y, 0), 0.1 * s, rz + PI / 2, 0.03 * s)


@model('workshop', 'b')
def workshop():
    for x, y in ((-0.82, 0.2), (0.3, 0.2), (-0.82, 0.8), (0.3, 0.8)):
        box(0.075, 0.075, 0.6, (x, y, 0), M.timber)
    box(1.2, 0.07, 0.56, (-0.26, 0.82, 0), M.wood)
    roof(1.36, 0.84, 0.38, (-0.26, 0.5, 0.58), M.roof_brown)
    box(0.62, 0.22, 0.22, (-0.3, 0.6, 0), M.wood_h)
    box(0.12, 0.08, 0.05, (-0.45, 0.6, 0.22), M.iron)
    box(0.2, 0.05, 0.03, (-0.2, 0.58, 0.22), M.steel)
    box(0.16, 0.1, 0.1, (-0.68, 0.34, 0), M.wood_dark)
    box(0.22, 0.09, 0.07, (-0.68, 0.34, 0.1), M.iron, taper=0.75)
    logs((0.66, 0.55, 0), n=3, length=0.62, r=0.065, rz=PI / 2)
    trebuchet((0.22, -0.3, 0), s=0.98, rz=PI / 4)
    wheel((-0.78, -0.2, 0), 0.17, 0.5)
    for i in range(4):
        box(0.6, 0.09, 0.035, (-0.45, -0.8 + (i % 2) * 0.03, i * 0.036), M.wood_light, rz=0.25 + i * 0.05, bevel=0.006)


@model('academy', 'b')
def academy():
    box(1.6, 1.3, 0.1, (-0.08, 0.16, 0), M.stone_dark)
    h = Block(1.15, 0.86, 0.8, (-0.22, 0.3, 0.1), M.stone_pale)
    roof(1.32, 1.04, 0.56, (-0.22, 0.3, 0.88), M.roof_green, gable=M.stone_pale)
    h.door('front', -0.36, 0.26, 0.48, arch=True)
    for u in (0.04, 0.36):
        p, rz = h.spot('front', u, 0.22)
        prism(arch_outline(0.2, 0.5), 0.04, p + Vector((0, 0.015, 0)), M.stone, rot=(PI / 2, 0, 0))
        prism(arch_outline(0.14, 0.44), 0.05, p + Vector((0, 0.015, 0.03)), M.glow, rot=(PI / 2, 0, 0))
    box(0.4, 0.22, 0.06, (-0.58, -0.22, 0.1), M.stone_dark)
    top = tower(0.56, -0.3, 0.31, 1.3, M.stone_pale_r, z=0.1, n=9)
    ball(0.29, (0.56, -0.3, top - 0.02), M.copper, s=(1, 1, 0.85), sub=3)
    cyl(0.012, 0.22, (0.56, -0.3, top + 0.2), M.gold, seg=6)
    ball(0.035, (0.56, -0.3, top + 0.43), M.gold, sub=1)
    box(0.05, 0.05, 0.34, (-0.72, -0.5, 0), M.iron, bevel=0.006)
    ball(0.055, (-0.72, -0.5, 0.38), M.glow, sub=1)
    pine((-0.86, 0.72, 0), 1.0, seed=2)
    bush((0.1, -0.62, 0), 0.14, seed=4, mat=M.leaf_light)
    return {'glow': [(-0.72, -0.5, 0.38)]}


def stall(at, rz, stripe, goods):
    """A market stall whose counter faces its own -Y."""
    P = local(at, rz)
    for x in (-0.27, 0.27):
        beam(P(x, -0.17, 0), P(x, -0.17, 0.4), 0.02, M.wood_dark)
        beam(P(x, 0.17, 0), P(x, 0.17, 0.52), 0.02, M.wood_dark)
    box(0.6, 0.22, 0.2, P(0, -0.1, 0), M.wood_h, rz=rz, bevel=0.012)
    n = 6
    for i in range(n):
        x = -0.31 + 0.62 * (i + 0.5) / n
        mesh([P(x - 0.052, -0.26, 0.37), P(x + 0.052, -0.26, 0.37), P(x + 0.052, 0.2, 0.54), P(x - 0.052, 0.2, 0.54)],
             [(0, 1, 2, 3)], mat=stripe if i % 2 == 0 else M.cloth_white, smooth=False)
    for i, m in enumerate(goods):
        ball(0.045, P(-0.18 + i * 0.12, -0.1, 0.235), m, sub=1)


@model('market', 'b')
def market():
    stall((-0.45, 0.52, 0), 0.0, M.cloth_red, (M.apple, M.apple, M.pumpkin, M.cabbage))
    stall((0.35, 0.56, 0), 0.0, M.cloth_blue, (M.bread, M.bread, M.cabbage, M.apple))
    stall((0.58, -0.3, 0), PI / 2, M.cloth_green, (M.pumpkin, M.cabbage, M.cabbage, M.bread))
    # the well
    cyl(0.2, 0.2, (-0.38, -0.38, 0), M.stone_r, seg=18)
    cyl(0.15, 0.02, (-0.38, -0.38, 0.19), M.water_deep, seg=18)
    for x in (-0.56, -0.2):
        beam((x, -0.38, 0), (x, -0.38, 0.52), 0.022, M.wood_dark)
    roof(0.52, 0.36, 0.18, (-0.38, -0.38, 0.5), M.roof_red)
    beam((-0.56, -0.38, 0.42), (-0.2, -0.38, 0.42), 0.014, M.wood_light, square=False)
    crate((0.02, -0.7, 0), 0.17, 0.3)
    barrel((0.22, -0.74, 0))
    sack((-0.82, 0.02, 0))
    sack((-0.7, -0.08, 0), 0.08)
    crate((-0.02, 0.1, 0), 0.15, 0.6)
    for i in range(3):
        ball(0.04, (-0.05 + i * 0.045, 0.1, 0.17), M.apple, sub=1)


@model('muster', 'b')
def muster():
    cyl(0.9, 0.015, (0, 0, 0), M.dirt, seg=32)
    tent((-0.5, 0.42, 0), 0.34, 0.56, M.cloth_red)
    tent((0.4, 0.55, 0), 0.3, 0.5, M.cloth_blue)
    tent((0.6, -0.2, 0), 0.27, 0.45, M.cloth_red)
    flag((0.0, 0.05, 0), 1.55, M.cloth_gold, size=(0.62, 0.38), pole=0.024)
    campfire((-0.18, -0.45, 0))
    top = Vector((-0.66, -0.3, 0.5))
    for a in (0.3, 2.4, 4.5):
        foot = Vector((-0.66 + math.cos(a) * 0.13, -0.3 + math.sin(a) * 0.13, 0))
        beam(foot, foot + (top - foot) * 1.25, 0.011, M.wood_light, square=False)
        cyl(0.018, 0.06, foot + (top - foot) * 1.25, M.steel, r2=0.0, seg=6)
    cyl(0.09, 0.14, (0.25, -0.62, 0), M.cloth_red, seg=14)
    cyl(0.095, 0.02, (0.25, -0.62, 0.13), M.canvas, seg=14)
    crate((-0.2, 0.62, 0), 0.16, 0.2)
    return {'fire': [(-0.18, -0.45, 0.1)]}


@model('embassy', 'b')
def embassy():
    box(1.62, 1.36, 0.07, (0, 0.1, 0), M.stone_pale)
    box(1.46, 1.2, 0.07, (0, 0.16, 0.07), M.stone_pale)
    z = 0.14
    h = Block(1.2, 0.74, 0.76, (0, 0.38, z), M.plaster_w)
    for x in (-0.5, -0.17, 0.17, 0.5):
        cyl(0.05, 0.64, (x, -0.22, z), M.stone_pale, seg=12)
        box(0.14, 0.14, 0.04, (x, -0.22, z + 0.62), M.stone_pale, bevel=0.008)
        box(0.14, 0.14, 0.04, (x, -0.22, z), M.stone_pale, bevel=0.008)
    box(1.24, 0.34, 0.1, (0, -0.1, z + 0.66), M.stone_pale)
    roof(1.4, 1.3, 0.48, (0, 0.2, z + 0.76), M.roof_green, axis='y', gable=M.plaster_w)
    cyl(0.1, 0.03, (0, -0.47, z + 0.94), M.gold, seg=16, rot=(PI / 2, 0, 0))
    h.door('front', 0, 0.3, 0.52, arch=True)
    h.window('right', -0.15, 0.26, 0.14, 0.26)
    h.window('right', 0.2, 0.26, 0.14, 0.26)
    box(0.3, 0.62, 0.012, (0, -0.32, z), M.cloth_red, bevel=0.0)
    flag((0.74, -0.52, 0), 0.95, M.cloth_red, size=(0.36, 0.22))
    flag((0.76, -0.08, 0), 0.95, M.cloth_blue, size=(0.36, 0.22))
    flag((0.78, 0.36, 0), 0.95, M.cloth_green, size=(0.36, 0.22))
    bush((-0.7, -0.52, 0), 0.13, seed=1, mat=M.leaf_light)
    bush((-0.74, 0.7, 0), 0.15, seed=2)


@model('watchtower', 'b')
def watchtower():
    box(0.92, 0.92, 0.14, (0, 0, 0), M.stone_dark)
    t = Block(0.62, 0.62, 1.95, (0, 0, 0.14), M.stone, bevel=0.03)
    t.door('front', 0, 0.2, 0.38, arch=True)
    t.slit('front', 0, 1.1)
    t.slit('right', 0, 0.7)
    t.slit('right', 0, 1.4)
    box(0.96, 0.96, 0.07, (0, 0, 2.06), M.timber)
    box(0.94, 0.94, 0.2, (0, 0, 2.13), M.wood)
    for x in (-0.42, 0.42):
        for y in (-0.42, 0.42):
            box(0.07, 0.07, 0.42, (x, y, 2.3), M.timber, bevel=0.008)
    roof(1.16, 1.16, 0.55, (0, 0, 2.7), M.roof_red, ridge=0)
    ball(0.04, (0, 0, 3.25), M.gold, sub=1)
    box(0.5, 0.5, 0.06, (0, 0, 2.33), M.iron)
    cyl(0.16, 0.2, (0, 0, 2.38), M.fire, r2=0.0, seg=7)
    ladder((0.4, -0.12, 0.14), (0.33, -0.12, 2.08), 0.14, 12)
    return {'fire': [(0, 0, 2.48)]}


# ============================================================ outlying lands
@model('farm', 'b')
def farm():
    mx, my = -0.48, 0.48
    cyl(0.33, 0.98, (mx, my, 0), M.plaster_w, r2=0.23, seg=18)
    cyl(0.3, 0.32, (mx, my, 0.96), M.roof_brown_r, r2=0.0, seg=18)
    box(0.16, 0.03, 0.3, (mx, my - 0.325, 0), M.door, bevel=0.006)
    box(0.1, 0.03, 0.12, (mx + 0.28, my, 0.5), M.dark, rz=PI / 2, bevel=0.0)
    hub = Vector((mx, my - 0.33, 0.86))
    beam(hub + Vector((0, 0.1, 0)), hub + Vector((0, -0.05, 0)), 0.03, M.wood_dark, square=False)
    hub = hub + Vector((0, -0.05, 0))
    for k in range(4):
        a = 0.35 + k * PI / 2
        d, p = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        beam(hub, hub + d * 0.62, 0.014, M.wood_dark)
        mesh([hub + d * 0.16, hub + d * 0.6, hub + d * 0.6 + p * 0.16, hub + d * 0.16 + p * 0.16], [(0, 1, 2, 3)],
             mat=M.canvas, smooth=False)
    b = Block(0.5, 0.44, 0.32, (0.5, 0.58, 0), M.plaster)
    b.door('front', 0, 0.15, 0.24)
    roof(0.64, 0.6, 0.3, (0.5, 0.58, 0.3), M.thatch, gable=M.plaster)
    box(1.06, 0.98, 0.02, (0.3, -0.38, 0), M.soil, bevel=0.0)
    for i in range(6):
        box(0.96, 0.08, 0.15, (0.3, -0.78 + i * 0.16, 0.02), M.wheat, bevel=0.03)
    for x, y, r in ((-0.62, -0.3, 0.15), (-0.4, -0.62, 0.13)):
        ball(r, (x, y, r * 0.75), M.hay, s=(1, 1, 1.15), sub=2, jitter=0.06, smooth=False)
    sx, sy = 0.2, -0.3
    beam((sx, sy, 0), (sx, sy, 0.42), 0.015, M.wood_dark)
    beam((sx - 0.13, sy, 0.3), (sx + 0.13, sy, 0.3), 0.012, M.wood_dark)
    box(0.12, 0.04, 0.13, (sx, sy, 0.2), M.cloth_red, bevel=0.01)
    ball(0.045, (sx, sy, 0.4), M.canvas, sub=1)
    cyl(0.07, 0.04, (sx, sy, 0.43), M.hay, r2=0.0, seg=8)


@model('lumber', 'b')
def lumber():
    b = Block(0.82, 0.62, 0.42, (-0.38, 0.45, 0), M.wood_h)
    b.door('front', -0.15, 0.2, 0.3)
    b.window('front', 0.2, 0.14, 0.13, 0.15)
    b.window('right', 0, 0.14, 0.13, 0.15)
    roof(1.0, 0.82, 0.4, (-0.38, 0.45, 0.4), M.roof_brown, gable=M.wood_h)
    box(0.13, 0.13, 0.45, (-0.62, 0.6, 0.45), M.stone, bevel=0.012)
    logs((0.42, 0.42, 0), n=3, length=0.78, r=0.075, rz=0.0)
    logs((0.45, -0.52, 0), n=2, length=0.6, r=0.07, rz=PI / 2)
    for x, y in ((-0.3, -0.35), (-0.7, -0.62), (0.05, -0.75)):
        cyl(0.085, 0.1, (x, y, 0), M.bark, seg=10)
        cyl(0.07, 0.012, (x, y, 0.095), M.wood_light, seg=10)
    beam((-0.3, -0.35, 0.1), (-0.2, -0.38, 0.36), 0.012, M.wood_light, square=False)
    box(0.09, 0.02, 0.07, (-0.29, -0.352, 0.1), M.steel, rz=0.3, bevel=0.004)
    for x in (-0.14, 0.14):
        beam((x - 0.09, -0.05, 0), (x + 0.09, -0.05, 0.2), 0.016, M.wood_dark)
        beam((x + 0.09, -0.05, 0), (x - 0.09, -0.05, 0.2), 0.016, M.wood_dark)
    cyl(0.055, 0.5, (-0.25, -0.05, 0.16), M.bark, seg=10, rot=(0, PI / 2, 0))
    pine((-0.8, -0.1, 0), 1.15, seed=1)
    pine((0.76, 0.8, 0), 1.35, seed=2)
    pine((-0.74, 0.86, 0), 1.05, seed=3)
    return {'smoke': [(-0.62, 0.6, 0.95)]}


@model('quarry', 'b')
def quarry():
    rock((-0.42, 0.52, 0), 0.6, seed=11, s=(1.25, 0.9, 1.15))
    rock((0.42, 0.66, 0), 0.5, seed=12, s=(1.3, 0.8, 0.95))
    rock((-0.8, -0.12, 0), 0.32, seed=13, s=(1, 1, 0.9))
    box(0.56, 0.4, 0.26, (0.08, 0.22, 0), M.rock, rz=0.12, bevel=0.03)
    box(0.36, 0.3, 0.2, (0.02, 0.24, 0.26), M.rock, rz=-0.1, bevel=0.03)
    for x, y, z, rz in ((0.55, -0.1, 0, 0.1), (0.6, -0.36, 0, -0.15), (0.57, -0.22, 0.15, 0.3), (0.2, -0.6, 0, 0.5), (-0.1, -0.72, 0, -0.2)):
        box(0.25, 0.18, 0.15, (x, y, z), M.block, rz=rz, bevel=0.015)
    top = Vector((-0.2, -0.25, 0.98))
    for a in (0.5, 2.6, 4.7):
        beam((-0.2 + math.cos(a) * 0.34, -0.25 + math.sin(a) * 0.34, 0), top, 0.024, M.wood_dark)
    beam(top, top + Vector((0, 0, -0.5)), 0.008, M.rope, square=False)
    box(0.2, 0.16, 0.13, top + Vector((0, 0, -0.63)), M.block, rz=0.4, bevel=0.012)
    P = local((-0.6, -0.62, 0), 0.4)
    box(0.34, 0.22, 0.1, P(0, 0, 0.1), M.wood_h, rz=0.4, bevel=0.012)
    for y in (-0.13, 0.13):
        wheel(P(0, y, 0), 0.09, 0.4 + PI / 2, 0.028)
    for i in range(3):
        rock(P(-0.08 + i * 0.08, 0, 0.19), 0.055, seed=20 + i, mat=M.block)
    for i, (x, y) in enumerate(((0.25, -0.2), (0.8, 0.2), (-0.35, -0.82), (0.36, -0.82))):
        rock((x, y, 0), 0.07, seed=30 + i)


@model('mine', 'b')
def mine():
    ball(0.78, (-0.08, 0.42, 0.05), M.rock_dark, s=(1.15, 0.95, 0.9), sub=2, jitter=0.1, smooth=False, seed=4)
    ball(0.5, (-0.05, 0.55, 0.5), M.grass_dark, s=(1.15, 0.95, 0.45), sub=2, jitter=0.08, smooth=False, seed=5)
    ex, ey = -0.1, -0.2
    box(0.34, 0.3, 0.4, (ex, ey + 0.1, 0), M.dark, bevel=0.0)
    for dx in (-0.2, 0.2):
        beam((ex + dx, ey - 0.06, 0), (ex + dx, ey - 0.06, 0.46), 0.035, M.timber)
    beam((ex - 0.26, ey - 0.06, 0.46), (ex + 0.26, ey - 0.06, 0.46), 0.04, M.timber)
    for dx in (-0.08, 0.08):
        beam((ex + dx, ey, 0.012), (ex + dx, -0.92, 0.012), 0.012, M.iron)
    for i in range(6):
        beam((ex - 0.13, ey - 0.08 - i * 0.12, 0.004), (ex + 0.13, ey - 0.08 - i * 0.12, 0.004), 0.014, M.wood_dark)
    box(0.24, 0.3, 0.15, (ex, -0.66, 0.07), M.wood_h, bevel=0.015)
    box(0.26, 0.32, 0.03, (ex, -0.66, 0.2), M.iron, bevel=0.008)
    for y in (-0.76, -0.56):
        for dx in (-0.1, 0.1):
            cyl(0.045, 0.03, (ex + dx - 0.015, y, 0.045), M.iron, seg=10, rot=(0, PI / 2, 0))
    for i in range(4):
        rock((ex - 0.05 + (i % 2) * 0.1, -0.72 + (i // 2) * 0.1, 0.2), 0.06, seed=40 + i, mat=M.ore)
    for i, (x, y, r) in enumerate(((0.52, -0.42, 0.13), (0.68, -0.3, 0.1), (0.6, -0.56, 0.09), (0.45, -0.26, 0.08))):
        rock((x, y, 0), r, seed=50 + i, mat=M.ore)
    beam((0.22, -0.3, 0), (0.22, -0.3, 0.48), 0.02, M.wood_dark)
    beam((0.22, -0.3, 0.46), (0.22, -0.42, 0.46), 0.014, M.wood_dark)
    ball(0.045, (0.22, -0.42, 0.4), M.glow, sub=1)
    beam((-0.55, -0.42, 0), (-0.45, -0.3, 0.42), 0.012, M.wood_light, square=False)
    box(0.2, 0.025, 0.035, (-0.45, -0.3, 0.4), M.steel, rz=0.9, bevel=0.004)
    barrel((-0.7, -0.68, 0))
    pine((0.62, 0.8, 0.0), 1.0, seed=7)
    pine((-0.78, 0.72, 0.0), 0.85, seed=8)
    return {'glow': [(0.22, -0.42, 0.4)]}


# ============================================================ building site and walls (for the interface)
@model('site', 'b')
def site():
    box(1.36, 1.36, 0.07, (0, 0, 0), M.stone_dark)
    box(1.14, 0.15, 0.46, (0, 0.52, 0.07), M.stone)
    box(0.15, 0.92, 0.3, (-0.5, 0.0, 0.07), M.stone)
    box(0.52, 0.15, 0.2, (0.3, -0.52, 0.07), M.stone)
    for x in (-0.42, 0.0, 0.42):
        for y in (0.3, 0.62):
            beam((x, y, 0.07), (x, y, 1.18), 0.022, M.wood_light)
    for z in (0.56, 0.98):
        box(1.0, 0.36, 0.03, (0, 0.46, z), M.wood_h, bevel=0.006)
        beam((-0.44, 0.3, z + 0.14), (0.44, 0.3, z + 0.14), 0.012, M.wood_light)
    beam((-0.42, 0.3, 0.07), (0.0, 0.3, 0.56), 0.014, M.wood_light)
    beam((0.42, 0.3, 0.07), (0.0, 0.3, 0.56), 0.014, M.wood_light)
    ladder((0.55, 0.1, 0.07), (0.44, 0.3, 1.0), 0.14, 7)
    logs((0.55, -0.1, 0), n=2, length=0.5, r=0.06, rz=PI / 2)
    for x, y, z, rz in ((-0.1, -0.2, 0.07, 0.2), (0.1, -0.12, 0.07, -0.3), (0.0, -0.17, 0.2, 0.5)):
        box(0.22, 0.16, 0.13, (x, y, z), M.block, rz=rz, bevel=0.012)
    crate((-0.25, -0.62, 0), 0.17, 0.3)
    barrel((-0.52, -0.62, 0))
    ball(0.2, (0.62, -0.6, 0.06), M.sand, s=(1.2, 1, 0.55), sub=2, jitter=0.05)


def gatehouse(at=(0, 0, 0), rz=0.0, h=1.1, banner=None, s=1.0, cap=None):
    """Two drum towers flanking an arched gate that opens toward its own -Y."""
    P = local(at, rz, s)
    out = (P(0, -1) - P(0, 0)).normalized()
    for x in (-0.52, 0.52):
        p = P(x, 0, 0)
        tower(p.x, p.y, 0.3 * s, (h + 0.35) * s, M.stone_r, z=p.z, n=max(8, round(8 * s)), cap=cap, cap_h=0.62 * s)
    box(0.8 * s, 0.44 * s, (h + 0.1) * s, P(0, 0, 0), M.stone, rz=rz)
    box(0.86 * s, 0.5 * s, 0.1 * s, P(0, 0, h + 0.08), M.stone, rz=rz)
    for y in (-0.19, 0.19):
        a, b_ = P(-0.36, y), P(0.36, y)
        merlons_line((a.x, a.y), (b_.x, b_.y), P(0, 0, h + 0.18).z, M.stone, size=0.13 * min(s, 1.25), h=0.13 * min(s, 1.25))
    rot = (PI / 2, 0, rz)
    face = P(0, -0.22, 0) - out * 0.02
    prism(arch_outline(0.5 * s, 0.74 * s), 0.05, face, M.stone_dark, rot=rot)
    prism(arch_outline(0.4 * s, 0.66 * s), 0.06, face, M.door, rot=rot)
    for i in range(3):
        box(0.4 * s, 0.03, 0.025 * s, P(0, -0.22, 0.12 + i * 0.16) + out * 0.03, M.iron, rz=rz, bevel=0.0)
    if banner is not None:
        for x in (-0.52, 0.52):
            p = P(x, 0, h * 0.95) + out * (0.3 * s + 0.01)
            prism([(-0.08 * s, 0), (0.08 * s, 0), (0.08 * s, -0.34 * s), (0, -0.42 * s), (-0.08 * s, -0.34 * s)], 0.015, p, banner, rot=rot)
    return out


@model('gate', 'b')
def gate():
    for x in (-1.05, 1.05):
        box(0.62, 0.3, 0.85, (x, 0, 0), M.stone)
        merlons_line((x - 0.3, -0.11), (x + 0.3, -0.11), 0.85, M.stone, size=0.13, h=0.13)
    gatehouse((0, 0, 0), 0.0, 1.05, banner=M.cloth_gold)
