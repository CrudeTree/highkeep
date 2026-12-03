"""Scene, material and shape helpers for the Highkeep artwork.

Everything in the game is drawn from one fixed camera: an orthographic view
turned 45 degrees and tilted 36 degrees above the horizon. Models are built from
simple shapes with their base centre at the origin; +X runs to the lower right
of the picture and -Y to the lower left, so the "front" (-Y) and "right" (+X)
faces of a box are the two the player sees.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Vector

ELEV = math.radians(36.0)          # camera height above the horizon
PX = 96.0                          # pixels per Blender unit on screen
CELL = 2.0                         # one building plot or map tile, in Blender units
_ROT = Euler((math.pi / 2 - ELEV, 0.0, math.radians(45.0)), 'XYZ')
_M = _ROT.to_matrix()
RIGHT, UP, BACK = _M @ Vector((1, 0, 0)), _M @ Vector((0, 1, 0)), _M @ Vector((0, 0, 1))
TW = CELL * math.sqrt(2.0) * PX    # on-screen width of one cell
TH = TW * math.sin(ELEV)           # and its height

_state = {}


def project(p):
    """World point -> screen units (x to the right, y up) measured from the origin."""
    p = Vector(p)
    return p.dot(RIGHT), p.dot(UP)


def grid(u, v, z=0.0):
    """Plot-grid position -> world. +u runs to the lower right, +v to the lower left."""
    return Vector((CELL * u, -CELL * v, z))


# --------------------------------------------------------------------------- scene
def _link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def _sun(name, travel, energy, color, angle, shadow=True):
    light = bpy.data.lights.new(name, 'SUN')
    light.energy, light.color, light.angle = energy, color, math.radians(angle)
    for target, attr in ((light, 'use_shadow'), (getattr(light, 'cycles', None), 'cast_shadow')):
        try:
            setattr(target, attr, shadow)
        except Exception:
            pass
    o = _link(bpy.data.objects.new(name, light))
    o.rotation_euler = Vector(travel).normalized().to_track_quat('-Z', 'Y').to_euler()
    o['keep'] = True
    return o


def setup(samples=96):
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    r = scene.render
    r.engine = 'CYCLES'
    c = scene.cycles
    c.samples, c.use_adaptive_sampling, c.adaptive_threshold = samples, True, 0.012
    c.use_denoising = True
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transparent_max_bounces = 6, 3, 2, 8
    c.filter_width = 1.3
    r.film_transparent = True
    r.resolution_percentage = 100
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'

    device = 'CPU'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA'):
            try:
                prefs.compute_device_type = kind
                prefs.get_devices()
            except Exception:
                continue
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == kind
                c.device, device = 'GPU', kind
                break
    except Exception as e:
        print('GPU not available:', e)
    _state['device'] = device

    # Sky: cool overhead, warm near and below the horizon (stands in for bounced light).
    world = bpy.data.worlds.new('Sky')
    scene.world = world
    try:
        world.use_nodes = True
    except Exception:
        pass
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    tc, sep, ramp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[2], ramp.inputs[0])
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.0, (1.0, 0.86, 0.70, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.75, (0.50, 0.68, 1.0, 1)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.62
    _state['sky'] = bg

    # Warm key light from the upper left, a cool shadowless fill for the right-hand faces.
    el = math.radians(57.0)
    _state['sun'] = _sun('Key', (0.72 * math.cos(el), 0.69 * math.cos(el), -math.sin(el)), 2.9, (1.0, 0.91, 0.74), 5.0)
    _state['fill'] = _sun('Fill', (-0.80, 0.18, -0.57), 0.85, (0.80, 0.87, 1.0), 20.0, shadow=False)

    cam = bpy.data.cameras.new('Cam')
    cam.type, cam.clip_start, cam.clip_end = 'ORTHO', 0.1, 600.0
    camo = _link(bpy.data.objects.new('Cam', cam))
    camo.rotation_euler = _ROT
    camo['keep'] = True
    scene.camera = camo
    _state['cam'] = camo

    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=300.0)
    me = bpy.data.meshes.new('Catcher')
    bm.to_mesh(me)
    bm.free()
    catcher = _link(bpy.data.objects.new('Catcher', me))
    catcher.is_shadow_catcher = True
    catcher['keep'] = True
    _state['catcher'] = catcher
    _materials()
    return device


def clear():
    for o in list(bpy.data.objects):
        if not o.get('keep'):
            bpy.data.objects.remove(o, do_unlink=True)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)
    _state['catcher'].hide_render = False


def frame(left, right, down, up, px=PX):
    """Point the camera at a window around the origin, in screen units. Returns the origin's pixel position."""
    scene = bpy.context.scene
    w, h = math.ceil((left + right) * px), math.ceil((down + up) * px)
    scene.render.resolution_x, scene.render.resolution_y = w, h
    cam = _state['cam']
    cam.data.ortho_scale = max(w, h) / px
    cam.location = RIGHT * ((w / px) / 2 - left) + UP * (up - (h / px) / 2) + BACK * 200.0
    return left * px, up * px


def render(path, opaque=False, jpeg=False):
    scene = bpy.context.scene
    s = scene.render.image_settings
    scene.render.film_transparent = not opaque
    if jpeg:
        s.file_format, s.color_mode, s.quality = 'JPEG', 'RGB', 92
    else:
        s.file_format, s.color_mode, s.color_depth, s.compression = 'PNG', 'RGBA', '8', 60
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# --------------------------------------------------------------------------- pixels
def load_px(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1].copy()      # top row first


def save_px(arr, path):
    h, w = arr.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1], dtype=np.float32).ravel())
    img.filepath_raw, img.file_format = path, 'PNG'
    img.save()
    bpy.data.images.remove(img)


def soften_shadows(arr, strength=0.78):
    """Ground shadows come out as pure black with partial alpha; ease them back a little."""
    shadow = (arr[..., :3].max(axis=-1) < 0.02) & (arr[..., 3] < 0.995)
    a = np.where(shadow, arr[..., 3] * strength, arr[..., 3])
    # Fade the faintest haze out to nothing, so a sprite never ends in a visible straight edge.
    t = np.clip((a - 0.02) / 0.08, 0.0, 1.0)
    arr[..., 3] = a * (t * t * (3 - 2 * t))
    return arr


def crop(arr, origin, pad=2, floor=6 / 255):
    """Trim to the visible pixels. Returns the cropped image, its anchor, and whether the render touched the frame edge."""
    arr = soften_shadows(arr)
    alpha = arr[..., 3]
    ys, xs = np.where(alpha > floor)
    if not len(ys):
        raise RuntimeError('the render came out empty')
    h, w = alpha.shape
    clipped = bool(ys.min() == 0 or xs.min() == 0 or ys.max() == h - 1 or xs.max() == w - 1)
    y0, y1 = max(int(ys.min()) - pad, 0), min(int(ys.max()) + pad + 1, h)
    x0, x1 = max(int(xs.min()) - pad, 0), min(int(xs.max()) + pad + 1, w)
    return arr[y0:y1, x0:x1], (round(origin[0] - x0, 1), round(origin[1] - y0, 1)), clipped


def shrink(arr, factor):
    """Box-filter downscale by a whole number, keeping edges clean (alpha-weighted)."""
    h, w = (arr.shape[0] // factor) * factor, (arr.shape[1] // factor) * factor
    a = arr[:h, :w].reshape(h // factor, factor, w // factor, factor, 4)
    alpha = a[..., 3:4]
    rgb = (a[..., :3] * alpha).sum(axis=(1, 3)) / np.maximum(alpha.sum(axis=(1, 3)), 1e-6)
    return np.concatenate([rgb, alpha.mean(axis=(1, 3))], axis=-1)


def sheet(items, path, bg=(0.42, 0.58, 0.30), cols=4, gap=10):
    """Lay cropped sprites out on a plain backdrop so they can be checked by eye."""
    if not items:
        return
    cw, ch = max(i.shape[1] for i in items) + gap, max(i.shape[0] for i in items) + gap
    rows = math.ceil(len(items) / cols)
    out = np.empty((rows * ch + gap, cols * cw + gap, 4), dtype=np.float32)
    out[..., :3], out[..., 3] = bg, 1.0
    for n, im in enumerate(items):
        x0 = gap + (n % cols) * cw + (cw - gap - im.shape[1]) // 2
        y0 = gap + (n // cols) * ch + (ch - gap - im.shape[0])
        a = im[..., 3:4]
        region = out[y0:y0 + im.shape[0], x0:x0 + im.shape[1], :3]
        region[:] = im[..., :3] * a + region * (1 - a)
    save_px(out, path)


# --------------------------------------------------------------------------- materials
def hexc(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (a,)


def _sin(node, ident):
    return next(s for s in node.inputs if s.identifier == ident)


def _sout(node, ident):
    return next(s for s in node.outputs if s.identifier == ident)


def _new_mat(name, rough, metal=0.0, spec=0.35):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec
    return m, m.node_tree, b


def flat(name, color, rough=0.85, metal=0.0, emit=0.0, spec=0.35):
    m, nt, b = _new_mat(name, rough, metal, spec)
    b.inputs['Base Color'].default_value = hexc(color)
    if emit:
        b.inputs['Emission Color'].default_value = hexc(color)
        b.inputs['Emission Strength'].default_value = emit
    return m


def mottled(name, c1, c2, scale=3.0, stretch=(1, 1, 1), rough=0.9, bump=0.0, detail=3.0, lo=0.35, hi=0.65):
    """Two colours blended by soft noise: grass, plaster, thatch, dirt."""
    m, nt, b = _new_mat(name, rough)
    tc, mp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeMapping')
    noise, ramp = nt.nodes.new('ShaderNodeTexNoise'), nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(_sout(tc, 'Object'), _sin(mp, 'Vector'))
    _sin(mp, 'Scale').default_value = stretch
    nt.links.new(_sout(mp, 'Vector'), _sin(noise, 'Vector'))
    _sin(noise, 'Scale').default_value = scale
    _sin(noise, 'Detail').default_value = detail
    nt.links.new(_sout(noise, 'Fac'), _sin(ramp, 'Fac'))
    e = ramp.color_ramp.elements
    e[0].position, e[0].color, e[1].position, e[1].color = lo, hexc(c1), hi, hexc(c2)
    nt.links.new(_sout(ramp, 'Color'), b.inputs['Base Color'])
    if bump:
        bn = nt.nodes.new('ShaderNodeBump')
        _sin(bn, 'Strength').default_value = bump
        nt.links.new(_sout(noise, 'Fac'), _sin(bn, 'Height'))
        nt.links.new(_sout(bn, 'Normal'), b.inputs['Normal'])
    return m


def _math(nt, op, a, b=None):
    n = nt.nodes.new('ShaderNodeMath')
    n.operation = op
    for sock, val in ((n.inputs[0], a), (n.inputs[1], b)):
        if val is None:
            continue
        if isinstance(val, (int, float)):
            sock.default_value = val
        else:
            nt.links.new(val, sock)
    return n.outputs[0]


def meadow(name, stops):
    """Open grassland: broad patches of colour with finer mottling on top."""
    m, nt, b = _new_mat(name, 0.95)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    fac = None
    for scale, detail, weight in ((0.16, 2.0, 0.55), (0.9, 3.0, 0.25), (5.0, 3.0, 0.2)):
        noise = nt.nodes.new('ShaderNodeTexNoise')
        nt.links.new(_sout(tc, 'Object'), _sin(noise, 'Vector'))
        _sin(noise, 'Scale').default_value = scale
        _sin(noise, 'Detail').default_value = detail
        part = _math(nt, 'MULTIPLY', _sout(noise, 'Fac'), weight)
        fac = part if fac is None else _math(nt, 'ADD', fac, part)
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(fac, _sin(ramp, 'Fac'))
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = stops[0][0], hexc(stops[0][1])
    e[1].position, e[1].color = stops[-1][0], hexc(stops[-1][1])
    for pos, col in stops[1:-1]:
        el = e.new(pos)
        el.color = hexc(col)
    nt.links.new(_sout(ramp, 'Color'), b.inputs['Base Color'])
    return m


def bricks(name, c1, c2, mortar, bw=0.5, rh=0.25, joint=0.02, bump=0.3, rough=0.9, mapping='box', upright=False, offset=0.5):
    """Courses of bricks, roof tiles or planks, laid out from the object's own shape (no UVs needed).

    mapping 'box' suits flat-sided shapes, 'round' suits towers and cones.
    upright turns the courses on end, for vertical boards.
    """
    m, nt, b = _new_mat(name, rough)
    N, L = nt.nodes.new, nt.links.new

    def math_(op, a, b_=None):
        return _math(nt, op, a, b_)

    tc = N('ShaderNodeTexCoord')
    pos, nrm = N('ShaderNodeSeparateXYZ'), N('ShaderNodeSeparateXYZ')
    L(_sout(tc, 'Object'), pos.inputs[0])
    L(_sout(tc, 'Normal'), nrm.inputs[0])
    x, y, z = pos.outputs[0], pos.outputs[1], pos.outputs[2]
    ax, ay, az = (math_('ABSOLUTE', nrm.outputs[i]) for i in range(3))
    if mapping == 'round':                  # wrap around the upright axis; the seam is hidden at the back
        across = math_('MULTIPLY', math_('ARCTAN2', math_('ADD', x, y), math_('SUBTRACT', x, y)), 0.42)
    else:                                   # along a wall: use whichever axis the face runs along
        side = math_('GREATER_THAN', ax, ay)
        across = math_('ADD', x, math_('MULTIPLY', math_('SUBTRACT', y, x), side))
    top = math_('GREATER_THAN', az, 0.93)   # flat tops get a proper two-way pattern
    u = math_('ADD', across, math_('MULTIPLY', math_('SUBTRACT', x, across), top))
    v = math_('ADD', z, math_('MULTIPLY', math_('SUBTRACT', y, z), top))
    comb = N('ShaderNodeCombineXYZ')
    L(v if upright else u, comb.inputs[0])
    L(u if upright else v, comb.inputs[1])
    tex = N('ShaderNodeTexBrick')
    tex.offset = offset
    L(comb.outputs[0], _sin(tex, 'Vector'))
    for ident, val in (('Color1', hexc(c1)), ('Color2', hexc(c2)), ('Mortar', hexc(mortar)), ('Scale', 1.0),
                       ('Mortar Size', joint), ('Mortar Smooth', 0.15), ('Bias', 0.0), ('Brick Width', bw), ('Row Height', rh)):
        _sin(tex, ident).default_value = val
    L(_sout(tex, 'Color'), b.inputs['Base Color'])
    if bump:
        bn = N('ShaderNodeBump')
        bn.invert = True
        _sin(bn, 'Strength').default_value = bump
        _sin(bn, 'Distance').default_value = 0.02
        L(_sout(tex, 'Fac'), _sin(bn, 'Height'))
        L(_sout(bn, 'Normal'), b.inputs['Normal'])
    return m


class _Palette:
    pass


M = _Palette()


def _materials():
    stone = dict(c1='#bdb6a5', c2='#a8a191', mortar='#857e70', bw=0.34, rh=0.15, joint=0.016)
    M.stone = bricks('stone', **stone)
    M.stone_r = bricks('stone_r', mapping='round', **stone)
    pale = dict(c1='#d3c9af', c2='#c2b79a', mortar='#978c75', bw=0.36, rh=0.16, joint=0.016)
    M.stone_pale = bricks('stone_pale', **pale)
    M.stone_pale_r = bricks('stone_pale_r', mapping='round', **pale)
    M.stone_dark = mottled('stone_dark', '#7d786e', '#928c80', scale=5.0, bump=0.2)
    M.rock = mottled('rock', '#8f8c85', '#a6a39b', scale=4.0, bump=0.3)
    M.rock_dark = mottled('rock_dark', '#5f5d5a', '#75726d', scale=4.0, bump=0.3)
    M.cobble = bricks('cobble', '#b3a68d', '#a39679', '#857a63', bw=0.3, rh=0.3, joint=0.03, bump=0.25)
    M.plaster = mottled('plaster', '#f1e5c6', '#e4d5ae', scale=6.0)
    M.plaster_w = mottled('plaster_w', '#f4efe2', '#e6dfcd', scale=6.0)
    M.timber = flat('timber', '#4b301c', 0.8)
    M.door = bricks('door', '#6b4526', '#5d3b20', '#3d2614', bw=2.0, rh=0.07, joint=0.012, upright=True, bump=0.2)
    M.wood = bricks('wood', '#a2713f', '#8e6034', '#5f3e20', bw=2.0, rh=0.1, joint=0.012, upright=True, bump=0.25)
    M.wood_h = bricks('wood_h', '#a2713f', '#8e6034', '#5f3e20', bw=2.0, rh=0.1, joint=0.012, bump=0.25)
    M.wood_light = flat('wood_light', '#c99c60', 0.8)
    M.wood_dark = flat('wood_dark', '#5b3d24', 0.85)
    M.bark = mottled('bark', '#6a4a2d', '#5a3d24', scale=12.0, stretch=(1, 1, 0.2), bump=0.3)
    M.thatch = mottled('thatch', '#dcb95c', '#b88f3d', scale=14.0, stretch=(1, 1, 0.25), bump=0.35)
    M.hay = mottled('hay', '#e2c766', '#c9a646', scale=16.0, bump=0.3)
    M.wheat = mottled('wheat', '#e6c453', '#cfa63a', scale=20.0, bump=0.3)
    tiles = dict(bw=0.2, rh=0.11, joint=0.014, bump=0.35, rough=0.75)
    for key, cols in (('red', ('#bb5231', '#a4442a', '#742c1c')), ('blue', ('#4a648f', '#3d547c', '#28395a')),
                      ('green', ('#42806c', '#376c5c', '#22483e')), ('brown', ('#8a6540', '#775535', '#4f3720'))):
        setattr(M, 'roof_' + key, bricks('roof_' + key, *cols, **tiles))
        setattr(M, 'roof_' + key + '_r', bricks('roof_' + key + '_r', *cols, mapping='round', **tiles))
    M.glow = flat('glow', '#ffcf6e', 0.5, emit=1.7)
    M.fire = flat('fire', '#ff9a3c', 0.5, emit=9.0)
    M.ember = flat('ember', '#ff5a1f', 0.5, emit=5.0)
    M.dark = flat('dark', '#1d1712', 0.9)
    M.iron = flat('iron', '#4a4d57', 0.42, metal=0.85)
    M.steel = flat('steel', '#aeb4bf', 0.32, metal=0.9)
    M.gold = flat('gold', '#eebf4c', 0.28, metal=1.0)
    M.copper = flat('copper', '#4f9c86', 0.5, metal=0.3)
    M.canvas = mottled('canvas', '#ece2c6', '#ddd0ad', scale=8.0)
    for key, col in (('gold', '#e6ac2c'), ('red', '#b5271f'), ('blue', '#2f5fb0'), ('green', '#3f8f55'),
                     ('white', '#f1ebdb'), ('purple', '#7a4aa0'), ('black', '#2a2a30')):
        setattr(M, 'cloth_' + key, flat('cloth_' + key, col, 0.75))
    M.grass = mottled('grass', '#74a047', '#5e8d3c', scale=2.2, detail=4.0)
    M.grass_dark = mottled('grass_dark', '#56823a', '#487332', scale=3.0)
    M.dirt = mottled('dirt', '#b0906a', '#967753', scale=5.0, bump=0.15)
    M.soil = mottled('soil', '#7d5c3b', '#6a4b2f', scale=9.0, bump=0.3)
    M.sand = mottled('sand', '#dcc694', '#cdb47e', scale=6.0)
    M.pine = mottled('pine', '#2f6340', '#27543a', scale=9.0)
    M.pine_light = mottled('pine_light', '#3f7a4c', '#356b42', scale=9.0)
    M.leaf = mottled('leaf', '#629a42', '#528837', scale=7.0)
    M.leaf_light = mottled('leaf_light', '#82b54f', '#6fa444', scale=7.0)
    M.leaf_autumn = mottled('leaf_autumn', '#d7922f', '#c2772a', scale=7.0)
    M.water = flat('water', '#3f8db0', 0.12, spec=0.8)
    M.water_deep = flat('water_deep', '#2f6f96', 0.12, spec=0.8)
    M.snow = flat('snow', '#f4f7fb', 0.6)
    M.skin = flat('skin', '#e3b48d', 0.7)
    M.horse = flat('horse', '#7a4f2e', 0.7)
    M.horse_dark = flat('horse_dark', '#3d2a1c', 0.7)
    M.horse_white = flat('horse_white', '#d9d2c4', 0.7)
    M.leather = flat('leather', '#7b5230', 0.75)
    M.ash = mottled('ash', '#4a4642', '#2f2c2a', scale=8.0)
    M.ore = mottled('ore', '#4b4a52', '#8a5a3c', scale=14.0, lo=0.55, hi=0.7, bump=0.3)
    M.block = mottled('block', '#ddd5c0', '#cbc2aa', scale=7.0)
    M.meadow = meadow('meadow', ((0.36, '#557f35'), (0.46, '#63903c'), (0.55, '#73a046'), (0.66, '#88ad50')))
    M.road = mottled('road', '#b89c72', '#a2875f', scale=3.0, bump=0.12)
    M.yard = mottled('yard', '#cdb78d', '#bca57a', scale=2.5)
    M.plot = mottled('plot', '#ab8c63', '#957651', scale=6.0, bump=0.3)
    M.flagstone = bricks('flagstone', '#cdc4ae', '#bdb39b', '#928970', bw=0.44, rh=0.44, joint=0.03, bump=0.2)
    M.wool = flat('wool', '#f2efe6', 0.95)
    M.reed = flat('reed', '#6f8f3a', 0.9)
    for key, col in (('fl_white', '#f6f2e4'), ('fl_yellow', '#f2cf45'), ('fl_red', '#d9534a'), ('fl_violet', '#9a78d0')):
        setattr(M, key, flat(key, col, 0.8))
    M.apple = flat('apple', '#c8362b', 0.5)
    M.cabbage = flat('cabbage', '#7fb24a', 0.7)
    M.pumpkin = flat('pumpkin', '#e58a2b', 0.6)
    M.bread = flat('bread', '#c98f4e', 0.8)
    M.rope = flat('rope', '#b79b6b', 0.9)


def local(at, rz=0.0, s=1.0):
    """A function that turns a model's own x, y, z into world space (moved, turned and scaled)."""
    at, c, sn = Vector(at), math.cos(rz), math.sin(rz)
    return lambda x, y, z=0.0: at + Vector(((x * c - y * sn) * s, (x * sn + y * c) * s, z * s))


# --------------------------------------------------------------------------- shapes
def _finish(bm, name, mat, at, rz=0.0, rot=None, bevel=0.0, smooth=True, sharp=42.0):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(sharp))
    if mat is not None:
        me.materials.append(mat)
    o = _link(bpy.data.objects.new(name, me))
    o.location = at
    o.rotation_euler = rot if rot is not None else (0.0, 0.0, rz)
    if bevel > 0:
        mod = o.modifiers.new('Bevel', 'BEVEL')
        mod.width, mod.segments, mod.limit_method, mod.angle_limit = bevel, 2, 'ANGLE', math.radians(35)
        try:
            mod.harden_normals = True
        except Exception:
            pass
    return o


def box(sx, sy, sz, at=(0, 0, 0), mat=None, rz=0.0, rot=None, bevel=0.025, taper=1.0, name='box'):
    """A box standing on `at`. taper < 1 narrows the top."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1.0
        v.co.x, v.co.y, v.co.z = v.co.x * sx * k, v.co.y * sy * k, (v.co.z + 0.5) * sz
    return _finish(bm, name, mat, at, rz, rot, min(bevel, min(sx, sy, sz) * 0.3))


def cyl(r, h, at=(0, 0, 0), mat=None, r2=None, seg=20, rz=0.0, rot=None, bevel=0.0, smooth=True, name='cyl'):
    """A cylinder, cone (r2=0) or tapered drum standing on `at`."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    for v in bm.verts:
        v.co.z += h / 2
    return _finish(bm, name, mat, at, rz, rot, bevel, smooth, sharp=50.0)


def ball(r, at=(0, 0, 0), mat=None, s=(1, 1, 1), sub=2, jitter=0.0, seed=0, smooth=True, rz=0.0, name='ball'):
    """A sphere centred on `at`; jitter and smooth=False make rocks and tree crowns."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    rnd = random.Random(seed)
    for v in bm.verts:
        if jitter:
            v.co *= 1 + rnd.uniform(-jitter, jitter)
        v.co.x, v.co.y, v.co.z = v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]
    return _finish(bm, name, mat, at, rz, None, 0.0, smooth, sharp=80.0)


def mesh(pts, faces, at=(0, 0, 0), mat=None, rz=0.0, rot=None, bevel=0.0, smooth=True, name='mesh'):
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _finish(bm, name, mat, at, rz, rot, bevel, smooth)


def roof(w, d, h, at=(0, 0, 0), mat=None, axis='x', ridge=1.0, rz=0.0, bevel=0.015, gable=None):
    """A pitched roof w (along X) by d (along Y). ridge=1 is a gable, less is hipped, 0 a pyramid.

    gable: a wall material to face the visible gable end with, so it does not read as roofing.
    """
    a, b = w / 2, d / 2
    base = [(-a, -b, 0), (a, -b, 0), (a, b, 0), (-a, b, 0)]
    if ridge <= 0.001:
        return mesh(base + [(0, 0, h)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)], at, mat, rz, bevel=bevel)
    if axis == 'x':
        pts, faces = base + [(-a * ridge, 0, h), (a * ridge, 0, h)], [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (3, 2, 1, 0)]
    else:
        pts, faces = base + [(0, -b * ridge, h), (0, b * ridge, h)], [(1, 2, 5, 4), (3, 0, 4, 5), (0, 1, 4), (2, 3, 5), (3, 2, 1, 0)]
    if gable is not None and ridge >= 0.999 and not rz:
        at_v, m = Vector(at), 0.09
        half = (b if axis == 'x' else a) - m
        tri = [(-half, 0.0), (half, 0.0), (0.0, h * half / (half + m))]
        if axis == 'x':     # the end that faces right
            prism(tri, 0.03, at_v + Vector((a - 0.015, 0, 0.012)), gable, rot=(math.pi / 2, 0, math.pi / 2))
        else:               # the end that faces front
            prism(tri, 0.03, at_v + Vector((0, -b + 0.015, 0.012)), gable, rot=(math.pi / 2, 0, 0))
    return mesh(pts, faces, at, mat, rz, bevel=bevel)


def prism(poly, h, at=(0, 0, 0), mat=None, rz=0.0, rot=None, bevel=0.0, name='prism'):
    """A flat outline (list of x, y) pushed up to height h."""
    n = len(poly)
    pts = [(x, y, 0.0) for x, y in poly] + [(x, y, h) for x, y in poly]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return mesh(pts, faces, at, mat, rz, rot, bevel=bevel, name=name)


def merlons_line(p0, p1, z, mat, size=0.16, h=0.16):
    """Battlements along one edge of a wall, from p0 to p1 (x, y)."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = math.hypot(dx, dy)
    n = max(2, round(length / (size * 1.9)))
    rz = math.atan2(dy, dx)
    for i in range(n):
        t = (size / 2 + i * (length - size) / (n - 1)) / length
        box(size, size * 0.72, h, (p0[0] + dx * t, p0[1] + dy * t, z), mat, rz=rz, bevel=0.012)


def beam(p0, p1, r=0.03, mat=None, square=True):
    """A straight timber or pole between two points."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    rot = d.to_track_quat('Z', 'Y').to_euler()
    if square:
        return box(r * 2, r * 2, d.length, p0, mat, rot=rot, bevel=r * 0.25)
    return cyl(r, d.length, p0, mat, seg=10, rot=rot)


# --------------------------------------------------------------------------- building parts
def arch_outline(w, h, n=10):
    """Outline of a round-topped opening standing on y = 0."""
    r = w / 2
    pts = [(-r, 0.0), (r, 0.0)]
    for i in range(n + 1):
        a = math.pi * i / n
        pts.append((r * math.cos(a), h - r + r * math.sin(a)))
    return pts


class Block:
    """An upright box that windows, doors and timbers can be hung on. 'front' is -Y, 'right' is +X."""

    def __init__(self, sx, sy, sz, at=(0, 0, 0), mat=None, bevel=0.025):
        self.sx, self.sy, self.sz, self.at = sx, sy, sz, Vector(at)
        self.obj = box(sx, sy, sz, at, mat, bevel=bevel)

    @property
    def top(self):
        return self.at.z + self.sz

    def width(self, face):
        return self.sx if face in ('front', 'back') else self.sy

    def spot(self, face, u=0.0, z=0.0):
        a = self.at
        if face == 'front':
            return Vector((a.x + u, a.y - self.sy / 2, a.z + z)), 0.0
        if face == 'back':
            return Vector((a.x + u, a.y + self.sy / 2, a.z + z)), 0.0
        if face == 'right':
            return Vector((a.x + self.sx / 2, a.y + u, a.z + z)), math.pi / 2
        return Vector((a.x - self.sx / 2, a.y + u, a.z + z)), math.pi / 2

    def panel(self, face, u, z, w, h, mat, out=0.03, bevel=0.008):
        """A thin slab lying on a face, sticking out by `out`."""
        p, rz = self.spot(face, u, z)
        return box(w, out * 2, h, p, mat, rz=rz, bevel=bevel)

    def window(self, face, u, z, w=0.13, h=0.2, lit=True, frame=None):
        self.panel(face, u, z - 0.022, w + 0.05, h + 0.044, frame or M.timber, 0.022)
        self.panel(face, u, z, w, h, M.glow if lit else M.dark, 0.03, 0.0)
        self.panel(face, u, z, 0.014, h, frame or M.timber, 0.036, 0.0)
        self.panel(face, u, z + h / 2 - 0.007, w, 0.014, frame or M.timber, 0.036, 0.0)

    def slit(self, face, u, z, h=0.24, lit=True):
        self.panel(face, u, z, 0.05, h, M.glow if lit else M.dark, 0.012, 0.0)

    def door(self, face, u=0.0, w=0.24, h=0.4, arch=False, mat=None, frame=None):
        frame = frame or M.timber
        if arch:
            p, rz = self.spot(face, u, 0)
            n = Vector((0, -1, 0)) if face == 'front' else Vector((1, 0, 0))
            rot = (math.pi / 2, 0, rz)
            prism(arch_outline(w + 0.08, h + 0.04), 0.045, p - n * 0.02, frame, rot=rot)
            prism(arch_outline(w, h), 0.06, p - n * 0.02, mat or M.door, rot=rot)
        else:
            self.panel(face, u, 0, w + 0.07, h + 0.035, frame, 0.025)
            self.panel(face, u, 0, w, h, mat or M.door, 0.035)

    def timbers(self, faces=('front', 'right'), t=0.05, mid=True, posts=0):
        """Half-timbering: corner posts and rails on the given faces."""
        for face in faces:
            w = self.width(face)
            for u in (-w / 2 + t / 2, w / 2 - t / 2):
                self.panel(face, u, 0, t, self.sz, M.timber, 0.018, 0.006)
            for k in range(posts):
                self.panel(face, -w / 2 + (k + 1) * w / (posts + 1), 0, t * 0.8, self.sz, M.timber, 0.016, 0.006)
            for z in ([0.0, self.sz - t] + ([self.sz * 0.5 - t / 2] if mid else [])):
                self.panel(face, 0, z, w, t, M.timber, 0.018, 0.006)

    def banner(self, face, u, z, w=0.2, h=0.5, mat=None):
        """A hanging pennant with a pointed foot."""
        p, rz = self.spot(face, u, z)
        poly = [(-w / 2, 0), (w / 2, 0), (w / 2, -h * 0.78), (0, -h), (-w / 2, -h * 0.78)]
        n = Vector((0, -1, 0)) if face == 'front' else Vector((1, 0, 0))
        prism(poly, 0.02, p + n * 0.03, mat or M.cloth_gold, rot=(math.pi / 2, 0, rz))
        self.panel(face, u, z - 0.01, w + 0.06, 0.03, M.wood_dark, 0.035, 0.006)


def merlons_rect(cx, cy, z, sx, sy, mat, size=0.16, h=0.16):
    """Battlements around the rim of a rectangle."""
    nx, ny = max(2, round(sx / (size * 1.9))), max(2, round(sy / (size * 1.9)))
    for i in range(nx):
        x = cx - sx / 2 + size / 2 + i * (sx - size) / (nx - 1)
        for y in (cy - sy / 2 + size * 0.36, cy + sy / 2 - size * 0.36):
            box(size, size * 0.72, h, (x, y, z), mat, bevel=0.012)
    for j in range(1, ny - 1):
        y = cy - sy / 2 + size / 2 + j * (sy - size) / (ny - 1)
        for x in (cx - sx / 2 + size * 0.36, cx + sx / 2 - size * 0.36):
            box(size * 0.72, size, h, (x, y, z), mat, bevel=0.012)


def merlons_round(cx, cy, z, r, mat, n=8, size=0.14, h=0.15):
    for i in range(n):
        a = (i + 0.5) / n * 2 * math.pi
        box(size, size * 0.72, h, (cx + math.cos(a) * r, cy + math.sin(a) * r, z), mat, rz=a + math.pi / 2, bevel=0.012)


def tower(cx, cy, r, h, mat=None, cap=None, cap_h=0.7, z=0.0, slits=True, n=8):
    """A round tower with a battlemented top, or a conical cap when `cap` is a material."""
    mat = mat or M.stone_r
    cyl(r * 1.08, 0.12, (cx, cy, z), mat, r2=r, seg=24)
    cyl(r, h, (cx, cy, z), mat, seg=24)
    cyl(r * 1.18, 0.15, (cx, cy, z + h - 0.03), mat, seg=24, bevel=0.015)
    top = z + h + 0.12
    if cap:
        cyl(r * 1.3, cap_h, (cx, cy, top), cap, r2=0.0, seg=24)
        ball(0.04, (cx, cy, top + cap_h), M.gold, sub=1)
    else:
        merlons_round(cx, cy, top, r * 1.06, mat, n=n)
    if slits:
        for a in (-math.pi / 4 - 0.55, -math.pi / 4 + 0.55):
            box(0.045, 0.03, 0.2, (cx + math.cos(a) * r, cy + math.sin(a) * r, z + h * 0.58), M.glow, rz=a + math.pi / 2, bevel=0.0)
    return top


def flag(at, h=1.0, mat=None, size=(0.5, 0.3), pole=0.018):
    """A pole with a banner streaming toward the right of the picture."""
    at = Vector(at)
    cyl(pole, h, at, M.wood_dark, seg=8)
    ball(pole * 2.2, at + Vector((0, 0, h)), M.gold, sub=1)
    nx, nz = 10, 4
    pts, faces = [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            t = i / nx
            wave = 0.05 * math.sin(t * 7.0) * t
            along = t * size[0]
            taper = 1.0 - 0.25 * t
            pts.append((at.x + (along + wave) * 0.7071, at.y + (along - wave) * 0.7071,
                        at.z + h - 0.05 - size[1] * (0.5 + (j / nz - 0.5) * taper) - 0.04 * t * t))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    mesh(pts, faces, (0, 0, 0), mat or M.cloth_gold)


def pine(at, h=1.2, seed=0):
    at, rnd = Vector(at), random.Random(seed)
    cyl(h * 0.055, h * 0.3, at, M.bark, seg=8)
    for i, (r, z0, hh) in enumerate(((0.34, 0.16, 0.46), (0.27, 0.40, 0.40), (0.19, 0.62, 0.38))):
        cyl(h * r, h * hh, at + Vector((0, 0, h * z0)), M.pine if i < 2 else M.pine_light, r2=0.0, seg=10, rz=rnd.random() * 3)


def tree(at, h=1.1, seed=0, mat=None, mat2=None):
    at, rnd = Vector(at), random.Random(seed)
    cyl(h * 0.06, h * 0.45, at, M.bark, r2=h * 0.04, seg=8)
    r = h * 0.33
    ball(r, at + Vector((0, 0, h * 0.62)), mat or M.leaf, sub=2, jitter=0.12, seed=seed, smooth=False)
    ball(r * 0.72, at + Vector((r * 0.55, -r * 0.3, h * 0.5)), mat2 or mat or M.leaf_light, sub=2, jitter=0.12, seed=seed + 1, smooth=False)
    ball(r * 0.66, at + Vector((-r * 0.5, r * 0.25, h * 0.78)), mat or M.leaf, sub=2, jitter=0.12, seed=seed + 2, smooth=False)


def bush(at, r=0.16, seed=0, mat=None):
    ball(r, Vector(at) + Vector((0, 0, r * 0.6)), mat or M.leaf, s=(1, 1, 0.75), sub=2, jitter=0.15, seed=seed, smooth=False)


def rock(at, r=0.2, seed=0, mat=None, s=(1, 1, 0.7)):
    ball(r, Vector(at) + Vector((0, 0, r * s[2] * 0.5)), mat or M.rock, s=s, sub=1, jitter=0.22, seed=seed, smooth=False, rz=seed * 1.7)


def barrel(at, r=0.085, h=0.2):
    at = Vector(at)
    cyl(r, h, at, M.wood, seg=14)
    for z in (h * 0.2, h * 0.75):
        cyl(r * 1.06, h * 0.07, at + Vector((0, 0, z)), M.iron, seg=14)
    cyl(r * 0.86, 0.012, at + Vector((0, 0, h - 0.004)), M.wood_dark, seg=14)


def crate(at, s=0.18, rz=0.0):
    at = Vector(at)
    box(s, s, s, at, M.wood_h, rz=rz, bevel=0.012)
    box(s * 1.04, s * 1.04, s * 0.14, at + Vector((0, 0, s * 0.86)), M.wood_dark, rz=rz, bevel=0.008)
    box(s * 1.04, s * 1.04, s * 0.14, at, M.wood_dark, rz=rz, bevel=0.008)


def sack(at, r=0.09, mat=None):
    at = Vector(at)
    ball(r, at + Vector((0, 0, r * 0.8)), mat or M.canvas, s=(1, 1, 1.05), sub=2)
    ball(r * 0.3, at + Vector((0, 0, r * 1.85)), mat or M.canvas, sub=1)


def logs(at, n=3, length=0.6, r=0.07, rz=0.0):
    """A neat stack of logs lying along local X."""
    at = Vector(at)
    c, s = math.cos(rz), math.sin(rz)
    for row in range(n):
        for i in range(n - row):
            off = (i - (n - row - 1) / 2) * r * 2.05
            p = at + Vector((-off * s - c * length / 2, off * c - s * length / 2, r + row * r * 1.78))
            cyl(r, length, p, M.bark, seg=10, rot=(0, math.pi / 2, rz))
            for end in (-0.002, length - 0.008):
                cyl(r * 0.86, 0.01, p + Vector((c * end, s * end, 0)), M.wood_light, seg=10, rot=(0, math.pi / 2, rz))


def fence(p0, p1, h=0.17, step=0.24, mat=None):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    n = max(1, round(d.length / step))
    for i in range(n + 1):
        box(0.035, 0.035, h, p0 + d * (i / n), mat or M.wood_dark, bevel=0.006)
    for z in (h * 0.45, h * 0.82):
        beam(p0 + Vector((0, 0, z)), p1 + Vector((0, 0, z)), 0.013, mat or M.wood_dark)


def ladder(p0, p1, w=0.13, rungs=6):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    side = Vector((d.y, -d.x, 0))
    side = (side.normalized() if side.length > 1e-4 else Vector((1, 0, 0))) * (w / 2)
    for sgn in (-1, 1):
        beam(p0 + side * sgn, p1 + side * sgn, 0.013, M.wood_light)
    for i in range(1, rungs + 1):
        q = p0 + d * (i / (rungs + 1))
        beam(q - side, q + side, 0.01, M.wood_light)


def tent(at, r=0.32, h=0.52, trim=None):
    """A round campaign tent with a coloured crown and a dark doorway on the front."""
    at = Vector(at)
    cyl(r, h, at, M.canvas, r2=0.0, seg=12)
    cyl(r * 0.4, h * 0.38, at + Vector((0, 0, h * 0.64)), trim or M.cloth_red, r2=0.0, seg=12)
    ball(0.03, at + Vector((0, 0, h + 0.01)), M.gold, sub=1)
    tilt = math.atan2(r, h)
    slant = math.hypot(r, h)
    prism([(-r * 0.3, 0), (r * 0.3, 0), (0, slant * 0.5)], 0.02, at + Vector((0, -r + 0.012, 0)), M.dark,
          rot=(math.pi / 2 - tilt, 0, 0))


def campfire(at, r=0.1):
    at = Vector(at)
    for i in range(7):
        a = i / 7 * 2 * math.pi
        rock(at + Vector((math.cos(a) * r, math.sin(a) * r, 0)), 0.035, seed=i, mat=M.rock_dark)
    cyl(r * 0.55, r * 1.1, at, M.fire, r2=0.0, seg=7)
    cyl(r * 0.3, r * 1.5, at + Vector((0.01, -0.01, 0)), M.glow, r2=0.0, seg=6)


def wheel(at, r=0.14, rz=0.0, w=0.035):
    """A spoked wheel standing upright, its axle along local X."""
    at = Vector(at) + Vector((0, 0, r))
    c, s = math.cos(rz), math.sin(rz)
    cyl(r, w, at - Vector((c * w / 2, s * w / 2, 0)), M.wood_dark, seg=18, rot=(0, math.pi / 2, rz))
    cyl(r * 0.8, w * 1.1, at - Vector((c * w * 0.55, s * w * 0.55, 0)), M.wood_light, seg=18, rot=(0, math.pi / 2, rz))
    cyl(r * 0.22, w * 1.6, at - Vector((c * w * 0.8, s * w * 0.8, 0)), M.iron, seg=10, rot=(0, math.pi / 2, rz))
