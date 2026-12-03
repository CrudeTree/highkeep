"""Render the Highkeep artwork with Blender.

    blender --background --factory-startup --python tools/art/render.py -- [options]

    --only a,b      just these pieces          --group b       just one group
    --samples N     render quality (96)        --sheet path    also save a contact sheet to check by eye
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import kit      # noqa: E402
import models   # noqa: E402
import city     # noqa: E402  (these add their pieces to models.REG)
import units    # noqa: E402
import world    # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'art')
MANIFEST = os.path.join(HERE, 'manifest.json')


def options():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opt = {}
    for i in range(0, len(args) - 1, 2):
        opt[args[i].lstrip('-')] = args[i + 1]
    return opt


def write_js(manifest):
    data = {'px': kit.PX, 'tw': round(kit.TW, 2), 'th': round(kit.TH, 2), 'sprites': manifest, 'city': city.LAYOUT}
    with open(os.path.join(ROOT, 'js', 'sprites.js'), 'w', encoding='utf-8') as f:
        f.write('// Written by tools/art/render.py - sizes and anchor points of the rendered artwork.\n')
        f.write('const ART = ' + json.dumps(data, separators=(',', ':'), sort_keys=True) + ';\n')


def main():
    opt = options()
    names = list(models.REG)
    if 'group' in opt:
        names = [n for n in names if models.REG[n]['group'] in opt['group'].split(',')]
    if 'only' in opt:
        wanted = opt['only'].split(',')
        missing = [n for n in wanted if n not in models.REG]
        if missing:
            raise SystemExit('unknown pieces: ' + ', '.join(missing))
        names = wanted
    device = kit.setup(int(opt.get('samples', 96)))
    print('ART rendering', len(names), 'pieces on', device)
    manifest = {}
    if os.path.exists(MANIFEST):
        with open(MANIFEST, encoding='utf-8') as f:
            manifest = json.load(f)
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, '_tmp.png')
    shots, started = [], time.time()
    for name in names:
        spec, t0 = models.REG[name], time.time()
        kit.clear()
        points = spec['fn']() or {}
        folder = os.path.join(OUT, spec['group'])
        os.makedirs(folder, exist_ok=True)
        px = spec.get('px', kit.PX)
        origin = kit.frame(*spec['frame'], px=px)
        loose = spec['group'] == 'i' or name.startswith('u_')      # icons and single figures stand on nothing
        kind = spec.get('kind', 'icon' if loose else 'sprite')
        if kind == 'scene':                      # a full opaque backdrop
            kit._state['catcher'].hide_render = True
            kit.render(os.path.join(folder, name + '.jpg'), opaque=True, jpeg=True)
            scene = kit.bpy.context.scene
            entry = {'g': spec['group'], 'w': scene.render.resolution_x, 'h': scene.render.resolution_y,
                     'ax': round(origin[0], 1), 'ay': round(origin[1], 1), 'ext': 'jpg'}
            img = None
        else:
            if kind == 'icon':
                kit._state['catcher'].hide_render = True
            kit.render(tmp)
            img = kit.load_px(tmp)
            if kind == 'overlay':                # transparent layer that lines up with a backdrop
                anchor, clipped = (round(origin[0], 1), round(origin[1], 1)), False
            else:
                img, anchor, clipped = kit.crop(img, origin)
            scale = spec.get('shrink', 1)
            if scale > 1:
                img, anchor = kit.shrink(img, scale), (round(anchor[0] / scale, 1), round(anchor[1] / scale, 1))
            kit.save_px(img, os.path.join(folder, name + '.png'))
            entry = {'g': spec['group'], 'w': int(img.shape[1]), 'h': int(img.shape[0]), 'ax': anchor[0], 'ay': anchor[1]}
            if clipped:
                print('ART WARNING', name, 'touches the edge of its frame - widen it')
            scale_px = px / scale
            fx = {}
            for key, pts in points.items():
                out = []
                for p in pts:
                    sx, sy = kit.project(p)
                    out.append([round(anchor[0] + sx * scale_px, 1), round(anchor[1] - sy * scale_px, 1)])
                fx[key] = out
            if fx:
                entry['fx'] = fx
        if px != kit.PX:
            entry['px'] = px
        manifest[name] = entry
        print('ART %-14s %4dx%-4d  %.1fs' % (name, entry['w'], entry['h'], time.time() - t0))
        if img is not None and max(img.shape[:2]) <= 900:
            shots.append(img)
    if os.path.exists(tmp):
        os.remove(tmp)
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)
    write_js(manifest)
    if opt.get('sheet'):
        kit.sheet(shots, opt['sheet'], cols=int(opt.get('cols', 4)))
    print('ART done in %.0fs' % (time.time() - started))


main()
