"""Soldiers, siege engines and the small icons used all over the interface."""
import math
import random

import bmesh
from mathutils import Vector

import kit
from kit import (M, ball, barrel, beam, box, crate, cyl, flag, local, logs, mesh, prism, rock, roof, sack, tower, wheel)
from models import PI, horse, model, trebuchet

FU = (1.05, 1.35, 0.55, 1.95)       # a soldier on foot
FH = (1.25, 1.6, 0.7, 1.9)          # a rider or an engine
FI = (0.95, 1.25, 0.6, 1.25)        # a small icon
FACE = PI / 4                       # turned to look straight out of the picture


def dome(r, at, mat, s=(1, 1, 1), sub=2, rz=0.0):
    """The top half of a ball, sitting flat on `at`."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts:
        v.co.x, v.co.y, v.co.z = v.co.x * s[0], v.co.y * s[1], max(v.co.z, 0.0) * s[2]
    return kit._finish(bm, 'dome', mat, Vector(at), rz, None, 0.0, True, sharp=60.0)


def figure(at=(0, 0, 0), rz=FACE, s=1.0, tunic=None, sleeves=None, legs=None, hat=None, hair=None, right=None, left=None,
           plume=None, cape=None, mounted=False, skin=None, lean=0.0):
    """A stocky toy soldier about one unit tall, facing its own -Y. `lean` tips a polearm forward (radians)."""
    P = local(at, rz, s)
    tunic, legs, skin = tunic or M.cloth_blue, legs or M.leather, skin or M.skin
    sleeves = sleeves or tunic
    z0 = 0.0
    if mounted:
        z0 = -0.2
        for x in (-0.2, 0.2):
            box(0.1 * s, 0.14 * s, 0.32 * s, P(x, -0.02, -0.26), legs, rz=rz, bevel=0.02)
            box(0.11 * s, 0.2 * s, 0.09 * s, P(x, -0.05, -0.3), M.dark, rz=rz, bevel=0.02)
    else:
        for x in (-0.088, 0.088):
            box(0.125 * s, 0.14 * s, 0.31 * s, P(x, 0, 0), legs, rz=rz, bevel=0.02)
            box(0.135 * s, 0.19 * s, 0.09 * s, P(x, -0.025, 0), M.dark, rz=rz, bevel=0.02)
    box(0.37 * s, 0.24 * s, 0.11 * s, P(0, 0, z0 + 0.26), tunic, rz=rz, bevel=0.03)
    box(0.35 * s, 0.22 * s, 0.37 * s, P(0, 0, z0 + 0.29), tunic, rz=rz, bevel=0.04, taper=0.88)
    box(0.36 * s, 0.23 * s, 0.045 * s, P(0, 0, z0 + 0.365), M.leather, rz=rz, bevel=0.01)
    for x in (-0.222, 0.222):
        box(0.1 * s, 0.115 * s, 0.29 * s, P(x, 0, z0 + 0.345), sleeves, rz=rz, bevel=0.03)
        ball(0.052 * s, P(x, -0.01, z0 + 0.32), skin, sub=2)
    if cape is not None:
        box(0.36 * s, 0.05 * s, 0.5 * s, P(0, 0.13, z0 + 0.17), cape, rz=rz, bevel=0.02, taper=0.8)
    hz = z0 + 0.8
    ball(0.155 * s, P(0, 0, hz), skin, sub=3)
    for x in (-0.058, 0.058):
        ball(0.021 * s, P(x, -0.143, hz + 0.012), M.dark, sub=1)
    if hat == 'straw':
        dome(0.158 * s, P(0, 0.005, hz + 0.02), hair or M.wood_dark)
        cyl(0.27 * s, 0.035 * s, P(0, 0, hz + 0.075), M.hay, seg=18)
        cyl(0.15 * s, 0.12 * s, P(0, 0, hz + 0.1), M.hay, r2=0.05 * s, seg=18)
    elif hat == 'kettle':
        cyl(0.225 * s, 0.03 * s, P(0, 0, hz + 0.05), M.steel, seg=20)
        dome(0.165 * s, P(0, 0, hz + 0.07), M.steel, s=(1, 1, 0.8))
    elif hat == 'helm':
        dome(0.17 * s, P(0, 0, hz + 0.02), M.steel)
        box(0.035 * s, 0.03 * s, 0.13 * s, P(0, -0.158, hz - 0.085), M.steel, rz=rz, bevel=0.006)
        cyl(0.173 * s, 0.035 * s, P(0, 0, hz + 0.005), M.gold, seg=20)
    elif hat == 'great':
        cyl(0.172 * s, 0.3 * s, P(0, 0, hz - 0.16), M.steel, seg=20, bevel=0.02)
        dome(0.172 * s, P(0, 0, hz + 0.14), M.steel, s=(1, 1, 0.45))
        box(0.2 * s, 0.03 * s, 0.035 * s, P(0, -0.165, hz + 0.01), M.dark, rz=rz, bevel=0.0)
        box(0.03 * s, 0.03 * s, 0.13 * s, P(0, -0.168, hz - 0.1), M.dark, rz=rz, bevel=0.0)
    elif hat == 'hood':
        dome(0.175 * s, P(0, 0.02, hz + 0.0), tunic)
        cyl(0.09 * s, 0.16 * s, P(0, 0.12, hz + 0.06), tunic, r2=0.0, seg=8, rot=(-1.0, 0, rz))
        box(0.44 * s, 0.3 * s, 0.09 * s, P(0, 0.01, z0 + 0.6), tunic, rz=rz, bevel=0.035)
    elif hat == 'cap':
        dome(0.165 * s, P(0, 0.01, hz + 0.03), tunic, s=(1, 1.05, 0.8))
        cyl(0.19 * s, 0.025 * s, P(0, -0.02, hz + 0.035), tunic, seg=16)
        beam(P(0.08, 0.02, hz + 0.1), P(0.2, 0.12, hz + 0.34), 0.02 * s, M.cloth_red)
    else:
        dome(0.162 * s, P(0, 0.008, hz + 0.02), hair or M.wood_dark)
    if plume is not None:
        ball(0.07 * s, P(0, 0.02, hz + 0.27), plume, s=(0.8, 1.5, 1.2), sub=2, rz=rz)
    hx, hy = -0.262, -0.09
    if right in ('spear', 'pike', 'fork', 'lance'):
        top = {'spear': 1.42, 'pike': 1.62, 'fork': 1.3, 'lance': 1.3}[right]
        low = z0 + 0.02 if not mounted else 0.1
        ty = hy - (top - low) * math.tan(lean)              # where the tip ends up when the shaft leans forward
        beam(P(hx, hy, low), P(hx, ty, top), 0.02 * s, M.wood_dark, square=False)
        if right == 'fork':
            beam(P(hx - 0.09, hy, top), P(hx + 0.09, hy, top), 0.016 * s, M.iron)
            for dx in (-0.09, 0.0, 0.09):
                cyl(0.016 * s, 0.2 * s, P(hx + dx, hy, top), M.iron, r2=0.0, seg=6)
        else:
            cyl(0.05 * s, 0.24 * s, P(hx, ty, top), M.steel, r2=0.0, seg=6, rot=(lean, 0, rz))
            if right == 'lance':
                prism([(0, 0), (0.3 * s, -0.07 * s), (0, -0.16 * s)], 0.012, P(hx, ty + 0.05 * math.tan(lean), top - 0.05), M.cloth_gold, rot=(PI / 2, 0, rz))
    elif right == 'sword':
        beam(P(hx, hy - 0.02, z0 + 0.36), P(hx - 0.1, hy - 0.1, z0 + 0.98), 0.024 * s, M.steel)
        beam(P(hx - 0.075, hy - 0.02, z0 + 0.4), P(hx + 0.065, hy - 0.04, z0 + 0.4), 0.02 * s, M.gold)
    elif right == 'axe':
        beam(P(hx, hy, z0 + 0.12), P(hx - 0.04, hy - 0.04, z0 + 0.92), 0.02 * s, M.wood_dark, square=False)
        prism([(0, 0), (0.17 * s, 0.07 * s), (0.2 * s, -0.06 * s), (0.17 * s, -0.19 * s), (0, -0.12 * s)], 0.03,
              P(hx - 0.04, hy - 0.025, z0 + 0.9), M.steel, rot=(PI / 2, 0, rz + PI))
    elif right == 'glass':
        beam(P(hx + 0.02, hy - 0.03, z0 + 0.42), P(hx + 0.1, hy - 0.2, z0 + 0.62), 0.03 * s, M.gold, square=False)
    if left == 'shield':
        poly = [(-0.15 * s, 0.34 * s), (0.15 * s, 0.34 * s), (0.15 * s, 0.13 * s), (0, -0.03 * s), (-0.15 * s, 0.13 * s)]
        prism(poly, 0.04 * s, P(0.22, -0.14, z0 + 0.24), M.cloth_red, rot=(PI / 2, 0, rz), bevel=0.008)
        prism([(x * 0.62, 0.115 * s + (y - 0.115 * s) * 0.62) for x, y in poly], 0.05 * s, P(0.22, -0.14, z0 + 0.24), M.cloth_gold, rot=(PI / 2, 0, rz))
    elif left == 'round':
        cyl(0.17 * s, 0.035 * s, P(0.22, -0.13, z0 + 0.42), M.wood, seg=18, rot=(PI / 2, 0, rz))
        cyl(0.06 * s, 0.05 * s, P(0.22, -0.13, z0 + 0.42), M.iron, seg=12, rot=(PI / 2, 0, rz))
    elif left == 'bow':
        pts = [P(0.27 + 0.13 * math.cos(a), -0.11, z0 + 0.62 + 0.46 * math.sin(a)) for a in [-1.25 + 2.5 * k / 8 for k in range(9)]]
        for p0, p1 in zip(pts, pts[1:]):
            beam(p0, p1, 0.018 * s, M.wood_light, square=False)
        beam(pts[0], pts[-1], 0.006 * s, M.dark, square=False)
        cyl(0.055 * s, 0.34 * s, P(-0.1, 0.14, z0 + 0.42), M.leather, seg=10, rot=(0.0, 0.35, rz))
        for dx in (-0.03, 0.0, 0.03):
            cyl(0.012 * s, 0.1 * s, P(-0.2 + dx, 0.14, z0 + 0.74), M.fl_white, seg=5)
    return P


def ram(at=(0, 0, 0), rz=0.0, s=1.0):
    """A roofed battering ram that strikes along its own +X."""
    P = local(at, rz, s)
    for y in (-0.26, 0.26):
        beam(P(-0.5, y, 0.14), P(0.5, y, 0.14), 0.035 * s, M.wood_dark)
        for x in (-0.44, 0.44):
            beam(P(x, y, 0.14), P(x * 0.9, y * 0.35, 0.72), 0.03 * s, M.wood)
    for x in (-0.5, 0.5):
        beam(P(x, -0.26, 0.14), P(x, 0.26, 0.14), 0.03 * s, M.wood_dark)
    beam(P(-0.42, 0, 0.74), P(0.42, 0, 0.74), 0.035 * s, M.timber)
    for sy in (-1, 1):
        mesh([tuple(P(-0.5, sy * 0.33, 0.34)), tuple(P(0.5, sy * 0.33, 0.34)), tuple(P(0.44, sy * 0.03, 0.8)), tuple(P(-0.44, sy * 0.03, 0.8))],
             [(0, 1, 2, 3)], mat=M.wood_h, smooth=False)
    cyl(0.075 * s, 1.3 * s, P(-0.62, 0, 0.36), M.bark, seg=12, rot=(0, PI / 2, rz))
    cyl(0.1 * s, 0.2 * s, P(0.66, 0, 0.36), M.iron, r2=0.05 * s, seg=12, rot=(0, PI / 2, rz))
    for x in (-0.25, 0.3):
        cyl(0.085 * s, 0.05 * s, P(x - 0.025, 0, 0.36), M.iron, seg=12, rot=(0, PI / 2, rz))
    for x in (-0.36, 0.36):
        for y in (-0.31, 0.31):
            wheel(P(x, y, 0), 0.13 * s, rz + PI / 2, 0.04 * s)


# ============================================================ troops
@model('u_levy', 'u', FU, px=144)
def u_levy():
    figure(rz=FACE + 0.25, tunic=M.leather, sleeves=M.canvas, legs=M.wood_dark, hat='straw', right='axe')


@model('u_pike', 'u', (1.05, 1.35, 0.55, 2.1), px=144)
def u_pike():
    figure(rz=FACE + 0.25, tunic=M.cloth_blue, sleeves=M.steel, legs=M.leather, hat='kettle', right='pike', left='round')


@model('u_archer', 'u', FU, px=144)
def u_archer():
    figure(rz=FACE + 0.25, tunic=M.cloth_green, legs=M.leather, hat='hood', left='bow')


@model('u_sword', 'u', FU, px=144)
def u_sword():
    figure(rz=FACE + 0.25, tunic=M.steel, sleeves=M.steel, legs=M.iron, hat='helm', right='sword', left='shield', plume=M.cloth_red)


@model('u_scout', 'u', (1.5, 1.8, 0.9, 2.0), px=144)
def u_scout():
    a = -0.12                                   # three-quarter view, riding towards the lower right
    H = horse((0, 0, 0), rz=a, coat=M.horse_white, s=1.15)
    figure(H(-0.03, 0, 0.62), rz=a + PI / 2, s=0.8, tunic=M.cloth_green, legs=M.leather, hat='cap', cape=M.cloth_green, mounted=True, right='glass')


@model('u_lancer', 'u', (1.5, 1.8, 0.9, 2.3), px=144)
def u_lancer():
    a = -PI / 2 + 0.12                          # three-quarter view the other way, so the shield faces us
    H = horse((0, 0, 0), rz=a, coat=M.horse_dark, s=1.2, cloth=M.cloth_red)
    figure(H(-0.03, 0, 0.62), rz=a + PI / 2, s=0.82, tunic=M.steel, sleeves=M.steel, legs=M.iron, hat='great', plume=M.cloth_red,
           right='lance', left='shield', mounted=True, lean=0.6)


@model('u_ram', 'u', FH, px=144)
def u_ram():
    ram((0, 0, 0), rz=-0.5, s=1.15)


@model('u_treb', 'u', (1.5, 1.6, 0.7, 2.2), px=144)
def u_treb():
    trebuchet((0, 0, 0), s=1.25, rz=PI / 4 + 0.35)


def squad(banner):
    for x, y, r in ((-0.3, -0.12, 0.2), (0.3, -0.16, -0.15), (0.02, 0.2, 0.05)):
        figure((x, y, 0), rz=FACE + r, s=0.62, tunic=banner, sleeves=M.steel, hat='kettle', right='spear', left='round')
    flag((0.03, 0.42, 0), 1.5, banner, size=(0.62, 0.36), pole=0.022)


for _name, _mat in (('gold', 'cloth_gold'), ('red', 'cloth_red'), ('green', 'cloth_green'), ('white', 'cloth_white')):
    model('army_' + _name, 'u', (1.0, 2.6, 0.6, 2.0))(lambda m=_mat: squad(getattr(M, m)))


# ============================================================ wall defences
@model('f_spike', 'i', FI)
def f_spike():
    cyl(0.52, 0.05, (0, 0, 0), M.soil, seg=24)
    cyl(0.42, 0.012, (0, 0, 0.05), M.dark, seg=24)
    rnd = random.Random(2)
    for i in range(11):
        a, r = i * 2.4, 0.08 + 0.3 * rnd.random()
        cyl(0.03, 0.3 + 0.12 * rnd.random(), (math.cos(a) * r, math.sin(a) * r, 0.04), M.wood_light, r2=0.0, seg=6)


@model('f_abatis', 'i', FI)
def f_abatis():
    P = local((0, 0, 0), FACE + 0.3)
    beam(P(-0.55, 0, 0.3), P(0.55, 0, 0.3), 0.045, M.bark, square=False)
    for x in (-0.42, -0.14, 0.14, 0.42):
        for sy in (-1, 1):
            a, b = P(x, sy * 0.36, 0.0), P(x, -sy * 0.36, 0.6)
            beam(a, b, 0.032, M.wood, square=False)
            d = (b - a).normalized()
            cyl(0.032, 0.1, b, M.wood_light, r2=0.0, seg=6, rot=d.to_track_quat('Z', 'Y').to_euler())


@model('f_tower', 'i', (0.95, 1.25, 0.6, 1.9))
def f_tower():
    top = tower(0, 0, 0.3, 0.95, M.stone_r, slits=True, n=6)
    for a in range(4):
        ang = a * PI / 2 + PI / 4
        box(0.05, 0.05, 0.3, (math.cos(ang) * 0.3, math.sin(ang) * 0.3, top - 0.02), M.timber, bevel=0.006)
    cyl(0.5, 0.4, (0, 0, top + 0.27), M.roof_red_r, r2=0.0, seg=20)
    ball(0.035, (0, 0, top + 0.67), M.gold, sub=1)


# ============================================================ resources and other small icons
@model('i_food', 'i', FI)
def i_food():
    sack((0.1, 0.2, 0), 0.24)
    P = local((-0.26, 0.12, 0), 0.0)
    for k, (dx, lean) in enumerate(((-0.06, -0.16), (0.0, 0.0), (0.06, 0.16))):
        beam(P(dx * 0.4, 0, 0), P(dx + lean * 0.5, 0, 0.5), 0.02, M.wheat, square=False)
        ball(0.055, P(dx + lean * 0.62, 0, 0.6), M.wheat, s=(0.8, 0.8, 1.8), sub=2)
    box(0.1, 0.1, 0.04, P(0, 0, 0.2), M.cloth_red, bevel=0.01)
    ball(0.15, (0.02, -0.26, 0.09), M.bread, s=(1.25, 0.95, 0.62), sub=3)
    ball(0.085, (0.36, -0.14, 0.085), M.apple, sub=3)
    ball(0.075, (0.3, -0.36, 0.075), M.apple, sub=3)
    cyl(0.01, 0.05, (0.36, -0.14, 0.16), M.wood_dark, seg=5)


@model('i_wood', 'i', FI)
def i_wood():
    logs((0, 0.02, 0), 3, 0.78, 0.125, rz=FACE - PI / 2 + 0.25)


@model('i_stone', 'i', FI)
def i_stone():
    box(0.42, 0.34, 0.26, (-0.2, 0.12, 0), M.block, rz=0.15, bevel=0.03)
    box(0.4, 0.32, 0.25, (0.24, -0.1, 0), M.block, rz=-0.2, bevel=0.03)
    box(0.36, 0.3, 0.22, (0.0, 0.04, 0.255), M.block, rz=0.5, bevel=0.03)
    rock((-0.26, -0.3, 0), 0.13, seed=3)
    rock((0.36, 0.3, 0), 0.1, seed=5)


@model('i_iron', 'i', FI)
def i_iron():
    rz = FACE - 0.3
    P = local((0, 0, 0), rz)
    for row, n in enumerate((3, 2, 1)):
        for i in range(n):
            x = (i - (n - 1) / 2) * 0.27
            box(0.24, 0.5, 0.13, P(x, 0, row * 0.125), M.steel, rz=rz, bevel=0.02, taper=0.78)


@model('i_gold', 'i', FI)
def i_gold():
    rnd = random.Random(4)
    for x, y, n in ((-0.2, 0.14, 7), (0.16, 0.18, 5), (0.0, -0.14, 4), (0.36, -0.1, 2)):
        for k in range(n):
            cyl(0.15, 0.036, (x + rnd.uniform(-0.012, 0.012), y + rnd.uniform(-0.012, 0.012), k * 0.04), M.gold, seg=20, bevel=0.006)
    cyl(0.15, 0.036, (-0.36, -0.2, 0.0), M.gold, seg=20, bevel=0.006)
    cyl(0.15, 0.036, (-0.3, -0.24, 0.075), M.gold, seg=20, rot=(0.9, 0.0, 0.4), bevel=0.006)


@model('i_pop', 'i', (0.95, 1.25, 0.6, 1.45))
def i_pop():
    figure((-0.32, 0.12, 0), rz=FACE + 0.3, s=0.78, tunic=M.cloth_green, legs=M.leather, hair=M.wood_dark)
    figure((0.32, 0.14, 0), rz=FACE - 0.2, s=0.78, tunic=M.cloth_red, legs=M.wood_dark, hair=M.hay)
    figure((0.0, -0.2, 0), rz=FACE + 0.05, s=0.84, tunic=M.cloth_blue, legs=M.leather, hat='straw')


@model('i_power', 'i', FI)
def i_power():
    cyl(0.34, 0.2, (0, 0, 0.1), M.gold, seg=24, bevel=0.012)
    cyl(0.36, 0.05, (0, 0, 0.08), M.gold, seg=24, bevel=0.01)
    cyl(0.3, 0.02, (0, 0, 0.3), M.cloth_red, seg=24)
    for i in range(8):
        a = i / 8 * 2 * PI + FACE
        x, y = math.cos(a) * 0.32, math.sin(a) * 0.32
        cyl(0.07, 0.22 if i % 2 == 0 else 0.13, (x, y, 0.29), M.gold, r2=0.0, seg=8)
        if i % 2 == 0:
            ball(0.04, (x, y, 0.53), M.cloth_red, sub=2)
        ball(0.036, (math.cos(a + PI / 8) * 0.345, math.sin(a + PI / 8) * 0.345, 0.2), M.cloth_blue if i % 2 else M.cloth_red, sub=2)


@model('i_truce', 'i', (0.8, 1.5, 0.5, 1.7))
def i_truce():
    cyl(0.16, 0.06, (0, 0, 0), M.stone_dark, seg=14)
    flag((0, 0, 0.05), 1.25, M.cloth_white, size=(0.85, 0.5), pole=0.03)


@model('i_weapons', 'i', (0.95, 1.25, 0.6, 1.6))
def i_weapons():
    P = local((0, 0, 0), FACE + 0.15)
    rot = (PI / 2, 0, FACE + 0.15)
    for x in (-0.42, 0.42):
        box(0.07, 0.07, 0.7, P(x, 0.1, 0), M.timber, bevel=0.01)
    for z in (0.22, 0.6):
        beam(P(-0.46, 0.1, z), P(0.46, 0.1, z), 0.03, M.wood_dark)
    # sword, axe, spear leaning on the rack
    beam(P(-0.26, -0.02, 0.02), P(-0.26, 0.07, 0.92), 0.028, M.steel)
    beam(P(-0.36, 0.06, 0.74), P(-0.16, 0.06, 0.74), 0.024, M.gold)
    beam(P(-0.26, 0.07, 0.76), P(-0.26, 0.09, 1.0), 0.026, M.leather)
    beam(P(0.02, -0.02, 0.02), P(0.02, 0.08, 0.95), 0.024, M.wood_dark, square=False)
    prism([(0, 0), (0.19, 0.08), (0.22, -0.07), (0.19, -0.2), (0, -0.13)], 0.035, P(0.02, 0.05, 0.95), M.steel, rot=rot)
    beam(P(0.3, -0.02, 0.02), P(0.3, 0.09, 1.2), 0.022, M.wood_dark, square=False)
    cyl(0.05, 0.22, P(0.3, 0.09, 1.2), M.steel, r2=0.0, seg=6)
    cyl(0.2, 0.04, P(0.02, -0.13, 0.26), M.cloth_blue, seg=18, rot=(PI / 2 - 0.25, 0, FACE + 0.15))
    cyl(0.07, 0.06, P(0.02, -0.14, 0.27), M.gold, seg=12, rot=(PI / 2 - 0.25, 0, FACE + 0.15))


@model('i_armor', 'i', FI)
def i_armor():
    rz = FACE + 0.1
    P = local((0, 0, 0), rz)
    poly = [(-0.34, 0.78), (0.34, 0.78), (0.34, 0.34), (0, 0.0), (-0.34, 0.34)]
    prism(poly, 0.07, P(0, 0.05, 0.04), M.steel, rot=(PI / 2 - 0.22, 0, rz), bevel=0.012)
    prism([(x * 0.8, 0.39 + (y - 0.39) * 0.8) for x, y in poly], 0.085, P(0, 0.05, 0.04), M.cloth_blue, rot=(PI / 2 - 0.22, 0, rz), bevel=0.01)
    prism([(-0.05, 0.1), (0.05, 0.1), (0.05, 0.7), (-0.05, 0.7)], 0.1, P(0, 0.05, 0.04), M.cloth_gold, rot=(PI / 2 - 0.22, 0, rz))
    prism([(-0.26, 0.47), (0.26, 0.47), (0.26, 0.57), (-0.26, 0.57)], 0.1, P(0, 0.05, 0.04), M.cloth_gold, rot=(PI / 2 - 0.22, 0, rz))


@model('i_cart', 'i', (1.0, 1.3, 0.6, 1.2))
def i_cart():
    from city import cart
    cart((0, 0, 0), rz=-0.45, load='sacks')
    barrel((-0.5, -0.3, 0), 0.1, 0.24)
    crate((0.42, 0.42, 0), 0.22, 0.3)


@model('i_map', 'i', (1.0, 1.3, 0.6, 1.1))
def i_map():
    rz = FACE - 0.2
    P = local((0, 0, 0), rz)
    box(1.0, 0.72, 0.03, P(0, 0, 0.02), M.canvas, rz=rz, bevel=0.008)
    for x in (-0.5, 0.5):
        cyl(0.05, 0.76, P(x, -0.38, 0.06), M.canvas, seg=12, rot=(-PI / 2, 0, rz))
        for y in (-0.39, 0.37):
            cyl(0.058, 0.03, P(x, y, 0.06), M.wood_dark, seg=12, rot=(-PI / 2, 0, rz))
    for x, y, r, mat in ((-0.2, 0.08, 0.17, M.leaf), (0.12, -0.08, 0.2, M.leaf_light), (0.26, 0.16, 0.1, M.leaf), (-0.28, -0.2, 0.1, M.water)):
        cyl(r, 0.012, P(x, y, 0.05), mat, seg=14)
    cyl(0.012, 0.3, P(0.1, -0.02, 0.05), M.wood_dark, seg=6)
    prism([(0, 0), (0.2, -0.06), (0, -0.13)], 0.012, P(0.1, -0.02, 0.35), M.cloth_red, rot=(PI / 2, 0, FACE))
    ball(0.035, P(-0.22, 0.12, 0.08), M.cloth_gold, sub=2)


@model('i_scroll', 'i', (1.0, 1.3, 0.6, 1.1))
def i_scroll():
    rz = FACE + 0.3
    P = local((0, 0, 0), rz)
    box(0.62, 0.72, 0.025, P(0, 0.02, 0.02), M.canvas, rz=rz, bevel=0.006)
    cyl(0.07, 0.7, P(-0.35, -0.36, 0.08), M.canvas, seg=14, rot=(0, PI / 2, rz))
    cyl(0.055, 0.7, P(-0.35, 0.4, 0.07), M.canvas, seg=14, rot=(0, PI / 2, rz))
    for x in (-0.37, 0.33):
        cyl(0.08, 0.04, P(x, -0.36, 0.08), M.wood_dark, seg=14, rot=(0, PI / 2, rz))
    for k in range(4):
        box(0.4 - 0.08 * (k % 2), 0.028, 0.008, P(-0.02 - 0.04 * (k % 2), 0.24 - k * 0.11, 0.045), M.dark, rz=rz, bevel=0)
    cyl(0.085, 0.03, P(0.16, -0.2, 0.045), M.cloth_red, seg=14)
    cyl(0.05, 0.014, P(0.16, -0.2, 0.075), M.ember, seg=10)


@model('i_hammer', 'i', FI)
def i_hammer():
    P = local((0, 0, 0), FACE + 0.2)
    box(0.5, 0.34, 0.16, P(0.02, 0.08, 0), M.wood_h, rz=FACE + 0.2, bevel=0.02)
    a, b = P(-0.26, -0.3, 0.05), P(0.2, 0.1, 0.62)
    beam(a, b, 0.032, M.wood_light, square=False)
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)).normalized()
    beam(b - n * 0.19, b + n * 0.19, 0.09, M.iron)
    for x, y in ((-0.3, 0.28), (0.36, -0.22)):
        cyl(0.012, 0.16, P(x, y, 0), M.steel, seg=6)
        cyl(0.03, 0.015, P(x, y, 0.15), M.steel, seg=8)
