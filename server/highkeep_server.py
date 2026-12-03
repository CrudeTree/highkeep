#!/usr/bin/env python3
"""Highkeep multiplayer service.

One small program, standard library only. It keeps a list of game servers (shared islands of up to ten
players), and for each one: who has settled where, which wild lands fly whose flag, the world chat, armies
marching on other players and the news each player has to be told. Everything else in a player's realm
(their city, their army, the computer lords around them) lives in that player's own browser.

    python3 highkeep_server.py --port 8791 --data ./data

It listens on 127.0.0.1 only; put a web server in front of it for /api/* (see README.md).
Nobody has a password here: joining a server hands the browser a random key, and only its hash is kept.
"""
import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import signal
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = 1
MAX_SERVERS = 30            # game servers kept at once
MAX_PLAYERS = 10            # people on one island
MAX_BODY = 160_000          # bytes in one request (a packed island is about 12,000)
MAX_BUSY = 48               # requests handled at one time
SERVER_IDLE_DAYS = 21       # an island nobody visits is cleared away after this long
PLAYER_IDLE_DAYS = 14       # a city nobody has opened is cleared away after this long
ONLINE_MS = 60_000
NEW_SHIELD_MS = int(os.environ.get('HIGHKEEP_NEW_SHIELD_MS', 30 * 60_000))     # a new city cannot be attacked by other players for this long
SACK_SHIELD_MS = int(os.environ.get('HIGHKEEP_SACK_SHIELD_MS', 30 * 60_000))   # nor can one that has just been sacked
LAND_GRACE_MS = int(os.environ.get('HIGHKEEP_LAND_GRACE_MS', 15 * 60_000))     # land taken from a player cannot be taken straight back
MAKE_PER_HOUR = int(os.environ.get('HIGHKEEP_MAKE_PER_HOUR', 4))                # servers one address may make in an hour
MARCH_STALE_MS = 15 * 60_000    # an army that never reported in is forgotten
MAX_LANDS = 30
MAX_MARCHES = 6
CHAT_KEEP = 150
EVENT_KEEP = 80
ID_RE = re.compile(r'^[a-z0-9]{6}$')
PID_RE = re.compile(r'^p[0-9]{1,6}$')
KEY_RE = re.compile(r'^[a-z_]{1,16}$')
TILES_RE = re.compile(r'^[a-z0-9.,]*$')
AL_RE = re.compile(r'^(a[0-9]{1,2})?$')
RES = ('food', 'wood', 'stone', 'iron', 'gold')
FORTS = ('spike', 'abatis', 'tower')


class Bad(Exception):
    """A request the service will not carry out. `code` is for the game, `msg` is for the player."""

    def __init__(self, status, code, msg):
        super().__init__(msg)
        self.status, self.code, self.msg = status, code, msg


def now_ms():
    return int(time.time() * 1000)


# ---------------------------------------------------------------- what comes in is cleaned before it is kept

def clean_text(value, limit):
    """Free text (chat): printable characters only, one line, cut to length. The game escapes it when shown."""
    s = ''.join(ch if ch.isprintable() else ' ' if ch.isspace() else '' for ch in str(value))
    return re.sub(r'\s+', ' ', s).strip()[:limit]


def clean_name(value, lo, hi, what):
    """Names of people, cities and servers: letters, digits, spaces, apostrophes and hyphens."""
    if not isinstance(value, str):
        raise Bad(400, 'name', f'Give {what}.')
    s = ''.join(ch for ch in value if ch.isalpha() or ch.isdigit() or ch in " '-")
    s = re.sub(r'\s+', ' ', s).strip()[:hi].strip()
    if len(s) < lo or not any(ch.isalpha() for ch in s):
        raise Bad(400, 'name', f'{what[0].upper() + what[1:]} needs at least {lo} letters (letters, digits, spaces, \' and - only).')
    return s


def num(value, lo, hi, default=0):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return default
    return max(lo, min(hi, value))


def whole(value, lo, hi, default=0):
    return int(num(value, lo, hi, default))


def count_map(value, keys=None, hi=10_000_000):
    """A table of counts, such as troops by kind. Unknown shapes become an empty table."""
    out = {}
    if not isinstance(value, dict):
        return out
    for k, v in list(value.items())[:24]:
        if not isinstance(k, str) or not KEY_RE.match(k) or (keys and k not in keys):
            continue
        n = whole(v, 0, hi)
        if n > 0:
            out[k] = n
    return out


def check_layout(L):
    """The island a server's first player lays out. Only the exact shape the game makes is accepted."""
    if not isinstance(L, dict):
        raise Bad(400, 'layout', 'The island was not sent.')
    w, h = L.get('w'), L.get('h')
    if not (isinstance(w, int) and isinstance(h, int) and not isinstance(w, bool) and 25 <= w <= 101 and w == h):
        raise Bad(400, 'layout', 'The island has the wrong size.')
    seats = L.get('seats')
    if not isinstance(seats, list) or len(seats) != MAX_PLAYERS:
        raise Bad(400, 'layout', 'The island has the wrong number of city sites.')
    out_seats = []
    for s in seats:
        if not (isinstance(s, list) and len(s) == 2 and all(isinstance(v, int) and not isinstance(v, bool) and 0 <= v < w for v in s)):
            raise Bad(400, 'layout', 'A city site lies off the island.')
        out_seats.append([s[0], s[1]])
    if len({(s[0], s[1]) for s in out_seats}) != len(out_seats):
        raise Bad(400, 'layout', 'Two city sites share one place.')
    lords = L.get('lords')
    if not isinstance(lords, list) or len(lords) > 90:
        raise Bad(400, 'layout', 'The island has too many lords.')
    out_lords = []
    for a in lords:
        if not (isinstance(a, list) and len(a) == 7 and isinstance(a[5], str) and AL_RE.match(a[5])):
            raise Bad(400, 'layout', 'A lord of the island is not written properly.')
        out_lords.append([clean_name(a[0], 2, 24, 'a lord\'s name'), clean_name(a[1], 2, 24, 'a city\'s name'),
                          whole(a[2], 0, w - 1), whole(a[3], 0, h - 1), round(float(num(a[4], 1, 10, 1)), 3), a[5], round(float(num(a[6], -70, 70, 0)), 2)])
    tiles = L.get('tiles')
    if not isinstance(tiles, str) or len(tiles) > 70_000 or not TILES_RE.match(tiles) or tiles.count(',') != w * h - 1:
        raise Bad(400, 'layout', 'The map of the island is not written properly.')
    return {'v': 1, 'seed': whole(L.get('seed'), 0, 4_294_967_295), 'w': w, 'h': h, 'seats': out_seats, 'lords': out_lords, 'tiles': tiles}


def key_hash(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def code_hash(code, salt_hex):
    return hashlib.pbkdf2_hmac('sha256', code.encode('utf-8'), bytes.fromhex(salt_hex), 20_000).hex()


# ---------------------------------------------------------------- the islands

class Realm:
    def __init__(self, data_dir):
        self.dir = data_dir
        self.lock = threading.RLock()
        self.servers = {}
        self.dirty = set()
        self.gone = set()
        self.buckets = {}       # per address: [tokens, last time]
        self.made = {}          # per address: times a server was created
        self.wrong = {}         # per address: times a join code was wrong
        os.makedirs(self.dir, exist_ok=True)
        for name in sorted(os.listdir(self.dir)):
            if not (name.startswith('s_') and name.endswith('.json') and ID_RE.match(name[2:-5])):
                continue
            try:
                with open(os.path.join(self.dir, name), encoding='utf-8') as f:
                    g = json.load(f)
                if g.get('id') == name[2:-5] and isinstance(g.get('players'), dict):
                    self.servers[g['id']] = g
            except (OSError, ValueError):
                print('could not read', name, flush=True)

    # ---- keeping

    def touch(self, g):
        g['active'] = now_ms()
        self.dirty.add(g['id'])

    def flush(self):
        with self.lock:
            todo = [(i, json.dumps(self.servers[i], separators=(',', ':'))) for i in self.dirty if i in self.servers]
            gone = list(self.gone)
            self.dirty.clear()
            self.gone.clear()
        for i, text in todo:
            path = os.path.join(self.dir, f's_{i}.json')
            try:
                with open(path + '.tmp', 'w', encoding='utf-8') as f:
                    f.write(text)
                os.replace(path + '.tmp', path)
            except OSError as e:
                print('could not save', i, e, flush=True)
        for i in gone:
            try:
                os.remove(os.path.join(self.dir, f's_{i}.json'))
            except OSError:
                pass

    def sweep(self):
        """Clear away what nobody uses any more."""
        t = now_ms()
        with self.lock:
            for g in list(self.servers.values()):
                for p in list(g['players'].values()):
                    if t - p['seen'] > PLAYER_IDLE_DAYS * 86_400_000:
                        self.remove_player(g, p, 'has not been seen for a long time, and their city stands empty.')
                if not g['players'] or t - g['active'] > SERVER_IDLE_DAYS * 86_400_000:
                    self.drop(g)
            for table, age in ((self.buckets, 600), (self.made, 3600), (self.wrong, 600)):
                for k in [k for k, v in table.items() if time.time() - (v[1] if table is self.buckets else max(v or [0])) > age]:
                    del table[k]

    def drop(self, g):
        self.servers.pop(g['id'], None)
        self.dirty.discard(g['id'])
        self.gone.add(g['id'])

    # ---- limits

    def allow(self, addr, cost=1.0):
        """About 12 requests a second for one address, with room for a burst."""
        with self.lock:
            t = time.time()
            b = self.buckets.setdefault(addr, [80.0, t])
            b[0] = min(80.0, b[0] + (t - b[1]) * 12.0)
            b[1] = t
            if b[0] < cost:
                return False
            b[0] -= cost
            return True

    def count_recent(self, table, addr, window, limit):
        t = time.time()
        table[addr] = [x for x in table.get(addr, []) if t - x < window]
        return len(table[addr]) < limit

    # ---- small helpers

    def game(self, gid):
        g = self.servers.get(gid) if isinstance(gid, str) and ID_RE.match(gid) else None
        if not g:
            raise Bad(404, 'noserver', 'That server no longer exists.')
        return g

    def player(self, g, body):
        pid, token = body.get('pid'), body.get('token')
        p = g['players'].get(pid) if isinstance(pid, str) and PID_RE.match(pid) else None
        if not p or not isinstance(token, str) or len(token) > 80 or not hmac.compare_digest(p['tok'], key_hash(token)):
            raise Bad(401, 'nokey', 'This browser is not a player on that server.')
        return p

    def other(self, g, me, pid):
        p = g['players'].get(pid) if isinstance(pid, str) and PID_RE.match(pid) else None
        if not p or p is me:
            raise Bad(404, 'noplayer', 'That lord is no longer on the island.')
        return p

    def say(self, g, text, pid='', name=''):
        g['chatN'] += 1
        g['chat'].append({'n': g['chatN'], 'pid': pid, 'name': name, 'text': text, 'at': now_ms()})
        del g['chat'][:-CHAT_KEEP]

    def tell(self, p, ev):
        p['evN'] += 1
        ev['id'] = p['evN']
        ev['at'] = now_ms()
        p['events'].append(ev)
        del p['events'][:-EVENT_KEEP]

    def remove_player(self, g, p, why):
        for i in [i for i, v in g['lands'].items() if v[0] == p['pid']]:
            del g['lands'][i]
        g['marches'] = [m for m in g['marches'] if m['from'] != p['pid'] and m['to'] != p['pid']]
        del g['players'][p['pid']]
        self.say(g, f"{p['name']} of {p['city']} {why}")
        self.dirty.add(g['id'])

    def public(self, g):
        t = now_ms()
        return {'id': g['id'], 'name': g['name'], 'players': len(g['players']), 'max': MAX_PLAYERS, 'locked': bool(g.get('code')),
                'online': sum(1 for p in g['players'].values() if t - p['seen'] < ONLINE_MS), 'age': t - g['created']}

    def settle(self, g, body):
        """Give a newcomer a site, a key and a place in the list."""
        lord = clean_name(body.get('lord'), 2, 20, 'your name')
        city = clean_name(body.get('city'), 2, 20, 'your city\'s name')
        if len(g['players']) >= MAX_PLAYERS:
            raise Bad(409, 'full', 'That server is full.')
        if any(p['name'].lower() == lord.lower() for p in g['players'].values()):
            raise Bad(409, 'taken', 'Somebody on that server already goes by that name. Pick another.')
        taken = {p['seat'] for p in g['players'].values()}
        seat = secrets.choice([i for i in range(MAX_PLAYERS) if i not in taken])
        g['seq'] += 1
        token, t = secrets.token_urlsafe(24), now_ms()
        p = {'pid': f"p{g['seq']}", 'tok': key_hash(token), 'name': lord, 'city': city, 'seat': seat, 'joined': t, 'seen': t,
             'pub': {'keep': 1, 'power': 0, 'wall': 0}, 'def': None, 'shield': t + NEW_SHIELD_MS, 'events': [], 'evN': 0, 'held': 0, 'said': 0, 'gave': 0}
        g['players'][p['pid']] = p
        self.say(g, f'A new lord, {lord}, has raised a keep at {city}.')
        self.touch(g)
        return p, token

    # ---- what the game asks for

    def list(self):
        with self.lock:
            rows = sorted((self.public(g) for g in self.servers.values()), key=lambda r: (-r['online'], -r['players'], r['age']))
            return {'servers': rows, 'max': MAX_SERVERS, 'v': VERSION}

    def create(self, addr, body):
        with self.lock:
            name = clean_name(body.get('name'), 3, 24, 'the server\'s name')
            layout = check_layout(body.get('layout'))
            code = body.get('code')
            if code is not None and not (isinstance(code, str) and 3 <= len(code) <= 24):
                raise Bad(400, 'code', 'A join code needs 3 to 24 characters.')
            if len(self.servers) >= MAX_SERVERS:
                raise Bad(409, 'toomany', 'There are as many servers as this service can hold. Join one of them, or try again another day.')
            if any(g['name'].lower() == name.lower() for g in self.servers.values()):
                raise Bad(409, 'taken', 'There is already a server by that name.')
            if not self.count_recent(self.made, addr, 3600, MAKE_PER_HOUR):
                raise Bad(429, 'slow', 'You have made several servers already. Wait a while before making another.')
            gid = next(i for i in iter(lambda: ''.join(secrets.choice('abcdefghjkmnpqrstuvwxyz23456789') for _ in range(6)), None) if i not in self.servers)
            t = now_ms()
            g = {'id': gid, 'name': name, 'code': None, 'created': t, 'active': t, 'layout': layout, 'players': {}, 'lands': {},
                 'chat': [], 'chatN': 0, 'marches': [], 'seq': 0}
            if code:
                salt = secrets.token_hex(8)
                g['code'] = {'salt': salt, 'hash': code_hash(code, salt)}
            p, token = self.settle(g, body)
            self.servers[gid] = g
            self.made[addr].append(time.time())
            self.touch(g)
            return {'id': gid, 'name': name, 'pid': p['pid'], 'token': token, 'seat': p['seat']}

    def join(self, addr, gid, body):
        with self.lock:
            g = self.game(gid)
            if g.get('code'):
                if not self.count_recent(self.wrong, addr, 600, 8):
                    raise Bad(429, 'slow', 'Too many wrong join codes. Wait ten minutes.')
                code = body.get('code')
                if not isinstance(code, str) or len(code) > 24 or not hmac.compare_digest(g['code']['hash'], code_hash(code, g['code']['salt'])):
                    self.wrong[addr].append(time.time())
                    raise Bad(403, 'code', 'That is not the join code for this server.')
            p, token = self.settle(g, body)
            return {'id': g['id'], 'name': g['name'], 'pid': p['pid'], 'token': token, 'seat': p['seat'], 'layout': g['layout']}

    def sync(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            t = now_ms()
            p['seen'] = t
            pub = body.get('pub')
            if isinstance(pub, dict):
                p['pub'] = {'keep': whole(pub.get('keep'), 1, 40, 1), 'power': whole(pub.get('power'), 0, 2_000_000_000), 'wall': whole(pub.get('wall'), 0, 40)}
            ack = whole(body.get('ack'), 0, 2_000_000_000)
            p['events'] = [e for e in p['events'] if e['id'] > ack]
            d = body.get('def')
            # While news of a battle is still on its way to this player, their own count of their troops is out of date.
            if isinstance(d, dict) and not any(e['t'] == 'battle' for e in p['events']):
                p['def'] = {'troops': count_map(d.get('troops')), 'forts': count_map(d.get('forts'), FORTS), 'wall': whole(d.get('wall'), 0, 40),
                            'atk': round(float(num(d.get('atk'), 1, 4, 1)), 3), 'dfn': round(float(num(d.get('dfn'), 1, 4, 1)), 3), 'res': count_map(d.get('res'), RES, 2_000_000_000)}
            g['marches'] = [m for m in g['marches'] if t - m['eta'] < MARCH_STALE_MS]
            after = whole(body.get('chatAfter'), 0, 2_000_000_000)
            self.touch(g)
            return {
                'now': t, 'name': g['name'], 'shield': p['shield'], 'grace': LAND_GRACE_MS,
                'players': [{'pid': q['pid'], 'name': q['name'], 'city': q['city'], 'seat': q['seat'], 'keep': q['pub']['keep'], 'power': q['pub']['power'],
                             'wall': q['pub']['wall'], 'ago': t - q['seen'], 'shield': q['shield']} for q in g['players'].values()],
                'lands': g['lands'],
                'chat': [c for c in g['chat'] if c['n'] > after][-60:], 'chatN': g['chatN'],
                'events': p['events'][:20],
                'marches': [m for m in g['marches'] if p['pid'] in (m['from'], m['to'])],
            }

    def chat(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            text, t = clean_text(body.get('text', ''), 200), now_ms()
            if not text:
                raise Bad(400, 'empty', 'Say something first.')
            if t - p.get('said', 0) < 800:
                raise Bad(429, 'slow', 'One thing at a time.')
            p['said'] = t
            self.say(g, text, p['pid'], p['name'])
            self.touch(g)
            return {'n': g['chatN']}

    def land(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            n = g['layout']['w'] * g['layout']['h']
            i, t = str(whole(body.get('i'), 0, n - 1)), now_ms()
            cur = g['lands'].get(i)
            if not body.get('on'):
                if cur and cur[0] == p['pid']:
                    del g['lands'][i]
                    self.touch(g)
                return {}
            if cur and cur[0] == p['pid']:
                return {}
            if cur and t - cur[1] < LAND_GRACE_MS:
                raise Bad(409, 'fresh', 'That land changed hands only a little while ago. Its new holder cannot be driven off it yet.')
            if sum(1 for v in g['lands'].values() if v[0] == p['pid']) >= MAX_LANDS:
                raise Bad(409, 'lands', 'You hold as much land as one lord may.')
            if cur and cur[0] in g['players']:
                self.tell(g['players'][cur[0]], {'t': 'land', 'i': int(i), 'by': p['pid'], 'name': p['name']})
            g['lands'][i] = [p['pid'], t]
            self.touch(g)
            return {}

    def march(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            q = self.other(g, p, body.get('to'))
            t = now_ms()
            if q['shield'] > t:
                raise Bad(409, 'shield', f"{q['name']} is under a truce for a while yet.")
            if sum(1 for m in g['marches'] if m['from'] == p['pid']) >= MAX_MARCHES:
                raise Bad(409, 'marches', 'You already have too many armies marching on other players.')
            g['seq'] += 1
            m = {'id': g['seq'], 'from': p['pid'], 'to': q['pid'], 'n': whole(body.get('n'), 1, 10_000_000, 1), 'start': t,
                 'eta': t + whole(body.get('dur'), 5_000, 6 * 3_600_000, 60_000)}
            g['marches'].append(m)
            p['shield'] = min(p['shield'], t)       # who draws a sword gives up their own truce
            self.touch(g)
            return {'mid': m['id'], 'eta': m['eta'], 'now': t}

    def recall(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            mid = body.get('mid')
            g['marches'] = [m for m in g['marches'] if not (m['id'] == mid and m['from'] == p['pid'])]
            self.touch(g)
            return {}

    def target(self, gid, body):
        """What an army or a scout finds when it reaches another player's walls."""
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            q = self.other(g, p, body.get('to'))
            return {'now': now_ms(), 'name': q['name'], 'city': q['city'], 'keep': q['pub']['keep'], 'shield': q['shield'],
                    'def': q['def'] or {'troops': {}, 'forts': {}, 'wall': 0, 'atk': 1, 'dfn': 1, 'res': {}}}

    def battle(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            q = self.other(g, p, body.get('to'))
            t = now_ms()
            m = next((m for m in g['marches'] if m['id'] == body.get('mid') and m['from'] == p['pid'] and m['to'] == q['pid']), None)
            if not m:
                raise Bad(404, 'nomarch', 'That army is not on the road.')
            if t < m['eta'] - 15_000:
                raise Bad(409, 'early', 'That army has not arrived yet.')
            if q['shield'] > t:
                g['marches'].remove(m)
                self.touch(g)
                raise Bad(409, 'shield', f"{q['name']} is under a truce.")
            win = bool(body.get('win'))
            ev = {'t': 'battle', 'by': p['pid'], 'name': p['name'], 'city': p['city'], 'win': win,
                  'a0': count_map(body.get('a0')), 'aLost': count_map(body.get('aLost')), 'd0': count_map(body.get('d0')), 'dLost': count_map(body.get('dLost')),
                  'f0': count_map(body.get('f0'), FORTS), 'fLeft': count_map(body.get('fLeft'), FORTS),
                  'loot': count_map(body.get('loot'), RES, 2_000_000_000) if win else {},
                  'rounds': whole(body.get('rounds'), 0, 99), 'wallMit': round(float(num(body.get('wallMit'), 0, 1, 0)), 3)}
            g['marches'].remove(m)
            d = q['def']
            if d and win:                           # nobody carries off more than about a third of what the city last reported
                ev['loot'] = {r: min(n, int(d['res'].get(r, 0) * 0.35) + 1) for r, n in ev['loot'].items()}
            if d:                                   # until the defender next reports in, the next army finds what this one left
                for u, n0 in ev['d0'].items():
                    if u in d['troops'] and n0 > 0:
                        d['troops'][u] = int(d['troops'][u] * max(0, n0 - ev['dLost'].get(u, 0)) / n0)
                for k, n0 in ev['f0'].items():
                    if k in d['forts'] and n0 > 0:
                        d['forts'][k] = int(d['forts'][k] * min(n0, ev['fLeft'].get(k, 0)) / n0)
                for r, n in ev['loot'].items():
                    d['res'][r] = max(0, d['res'].get(r, 0) - n)
            self.tell(q, ev)
            if win:
                q['shield'] = t + SACK_SHIELD_MS
                self.say(g, f"{p['name']} has sacked {q['city']}, seat of {q['name']}.")
            else:
                self.say(g, f"{q['name']} threw {p['name']}'s army back from the walls of {q['city']}.")
            self.touch(g)
            return {'shield': q['shield']}

    def caught(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            q = self.other(g, p, body.get('to'))
            t = now_ms()
            if t - p.get('gave', 0) < 1500:
                raise Bad(429, 'slow', 'One thing at a time.')
            p['gave'] = t
            self.tell(q, {'t': 'spy', 'by': p['pid'], 'name': p['name']})
            self.touch(g)
            return {}

    def gift(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            q = self.other(g, p, body.get('to'))
            res, t = count_map(body.get('res'), RES, 1_000_000), now_ms()
            if not res:
                raise Bad(400, 'empty', 'Nothing was sent.')
            if t - p.get('gave', 0) < 1500:
                raise Bad(429, 'slow', 'One wagon at a time.')
            p['gave'] = t
            self.tell(q, {'t': 'gift', 'by': p['pid'], 'name': p['name'], 'res': res})
            self.touch(g)
            return {}

    def leave(self, gid, body):
        with self.lock:
            g = self.game(gid)
            p = self.player(g, body)
            self.remove_player(g, p, 'has left the island.')
            if not g['players']:
                self.drop(g)
            return {}


# ---------------------------------------------------------------- the door

class Handler(BaseHTTPRequestHandler):
    server_version = 'Highkeep'
    sys_version = ''
    protocol_version = 'HTTP/1.1'
    timeout = 20
    realm = None
    busy = threading.BoundedSemaphore(MAX_BUSY)

    def log_message(self, fmt, *args):      # quiet: nothing about players is written to the log
        pass

    def address(self):
        ip = self.client_address[0]
        if ip in ('127.0.0.1', '::1'):      # only the web server in front of us may speak for somebody else
            fwd = self.headers.get('X-Forwarded-For', '')
            if fwd:
                ip = fwd.split(',')[-1].strip()[:64] or ip
        return ip

    def answer(self, status, obj):
        data = json.dumps(obj, separators=(',', ':')).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '86400')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        self.handle_one('GET')

    def do_POST(self):
        self.handle_one('POST')

    def handle_one(self, method):
        if not self.busy.acquire(blocking=False):
            self.close_connection = True
            return self.answer(503, {'ok': False, 'err': 'busy', 'msg': 'The service is busy. Try again in a moment.'})
        try:
            self.route(method)
        except Bad as e:
            self.answer(e.status, {'ok': False, 'err': e.code, 'msg': e.msg})
        except (BrokenPipeError, ConnectionError, TimeoutError):
            self.close_connection = True
        except Exception as e:      # a fault of ours: say so plainly, give nothing away
            print('fault:', type(e).__name__, e, flush=True)
            try:
                self.answer(500, {'ok': False, 'err': 'fault', 'msg': 'The service stumbled. Try again.'})
            except OSError:
                self.close_connection = True
        finally:
            self.busy.release()

    def body(self):
        try:
            size = int(self.headers.get('Content-Length', ''))
        except ValueError:
            self.close_connection = True
            raise Bad(411, 'length', 'The request did not say how long it is.')
        if size < 0 or size > MAX_BODY:
            self.close_connection = True
            raise Bad(413, 'big', 'That request is too big.')
        raw = self.rfile.read(size)
        try:
            obj = json.loads(raw.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            raise Bad(400, 'json', 'The request could not be read.')
        if not isinstance(obj, dict):
            raise Bad(400, 'json', 'The request could not be read.')
        return obj

    def route(self, method):
        R = self.realm
        addr = self.address()
        path = self.path.split('?', 1)[0].rstrip('/')
        body = self.body() if method == 'POST' else None     # always read, so the connection stays in step
        if not R.allow(addr):
            raise Bad(429, 'slow', 'Too many requests. Slow down a little.')
        parts = path.split('/')[1:]                          # ['api', 'servers', id, action]
        if len(parts) < 2 or parts[0] != 'api':
            raise Bad(404, 'nothing', 'Nothing here.')
        if method == 'GET':
            if parts[1:] == ['health']:
                return self.answer(200, {'ok': True, 'name': 'highkeep', 'v': VERSION})
            if parts[1:] == ['servers']:
                return self.answer(200, dict(R.list(), ok=True))
            raise Bad(404, 'nothing', 'Nothing here.')
        if parts[1:] == ['servers']:
            return self.answer(200, dict(R.create(addr, body), ok=True))
        if len(parts) == 4 and parts[1] == 'servers':
            gid, act = parts[2], parts[3]
            if act == 'join':
                return self.answer(200, dict(R.join(addr, gid, body), ok=True))
            fn = {'sync': R.sync, 'chat': R.chat, 'land': R.land, 'march': R.march, 'recall': R.recall, 'target': R.target,
                  'battle': R.battle, 'caught': R.caught, 'gift': R.gift, 'leave': R.leave}.get(act)
            if fn:
                return self.answer(200, dict(fn(gid, body), ok=True))
        raise Bad(404, 'nothing', 'Nothing here.')


def main():
    ap = argparse.ArgumentParser(description='Highkeep multiplayer service')
    ap.add_argument('--host', default='127.0.0.1')
    ap.add_argument('--port', type=int, default=8791)
    ap.add_argument('--data', default=os.environ.get('STATE_DIRECTORY') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data'))
    args = ap.parse_args()
    realm = Realm(args.data)
    Handler.realm = realm

    def keeper():
        n = 0
        while True:
            time.sleep(4)
            n += 1
            try:
                if n % 150 == 0:
                    realm.sweep()
                realm.flush()
            except Exception as e:
                print('keeper:', type(e).__name__, e, flush=True)

    threading.Thread(target=keeper, daemon=True).start()
    ThreadingHTTPServer.request_queue_size = 128
    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    httpd.daemon_threads = True

    def stop(*_):                           # asked to stop: leave through the door, so the last changes are written down
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    print(f'Highkeep multiplayer service on http://{args.host}:{args.port}  ({len(realm.servers)} servers, data in {args.data})', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        realm.flush()


if __name__ == '__main__':
    main()
