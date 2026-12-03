# Highkeep multiplayer service

`highkeep_server.py` is the small program behind **Multiplayer server** in the game. Python 3, standard library only, no database: it keeps one JSON file per game server in its data folder.

    python3 highkeep_server.py --port 8791 --data /var/lib/highkeep

It listens on 127.0.0.1 only. Put a web server in front of it that passes `/api/*` through.

## What it keeps

For each game server (an island for up to ten players):

- its name, the island layout (made by the player who created the server) and, if it has a join code, a salted hash of that code;
- for each player: name, city name, seat on the island, keep level, power, the defences and stores their game last reported, their protection, when they last visited, and a hash of the random key their browser was given when they joined;
- which wild lands each player holds;
- the last 150 chat lines, and the news each player has yet to be told (attacks, supplies, caught scouts);
- armies on the march between players.

It keeps no passwords, email addresses or anything else about the people playing. A player's own realm (city, army, reports, the computer lords) stays in their browser.

## Limits

- 30 game servers at once, 10 players on each.
- One address may make 4 servers an hour, and try 8 wrong join codes in ten minutes.
- An island nobody visits for 21 days is cleared away, and so is a city nobody opens for 14 days.
- A request may be 160 KB at most; one address gets about 12 requests a second. One chat line every 0.8 seconds, cut to 200 characters.
- Names keep letters, digits, spaces, `'` and `-` only; chat keeps printable characters only. The game escapes everything it shows.

For testing, these change the timings (milliseconds): `HIGHKEEP_NEW_SHIELD_MS`, `HIGHKEEP_SACK_SHIELD_MS`, `HIGHKEEP_LAND_GRACE_MS`; and `HIGHKEEP_MAKE_PER_HOUR` the servers one address may make.

## Running it on a Linux server

[`highkeep.service`](highkeep.service) is a systemd unit for a copy of the game at `/srv/highkeep`:

    cp /srv/highkeep/server/highkeep.service /etc/systemd/system/
    systemctl daemon-reload
    systemctl enable --now highkeep
    curl http://127.0.0.1:8791/api/health

It runs as a throwaway user that can write only to `/var/lib/highkeep`. After updating the code (`git pull`), restart it with `systemctl restart highkeep`.

Then send `/api/*` to it. With Caddy:

    highkeep.example.com {
        encode gzip
        handle /api/* {
            reverse_proxy 127.0.0.1:8791
        }
        handle {
            root * /srv/highkeep
            file_server {
                hide .git server
            }
        }
    }

The game looks for the service on the address it was loaded from when that is `localhost` or `highkeep.playchessx.com`, and at `https://highkeep.playchessx.com` otherwise (`base` near the top of `js/net.js`). A copy hosted somewhere else should change that line.
