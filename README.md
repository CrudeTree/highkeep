# Highkeep

A browser strategy game: build a walled city, raise an army, deal with rival lords and their envoys, and hold out when they band together against you.

**Play it here: https://crudetree.github.io/highkeep/** (or https://highkeep.playchessx.com/)

It runs in the browser on a computer or a phone. Click **?** at the top of the game for a short guide.

## Solo or multiplayer

The first time you open the game it asks how you want to play.

- **Solo**: an island of your own with 56 computer lords. It runs entirely in your browser, and you can pause it.
- **Multiplayer server**: an island shared with up to ten people. Make a server (with a join code if you only want friends you give it to), or join one from the list. Each player builds their own city; the server carries what players share: where everyone has settled, which lands fly whose flag, the world chat, attacks between players, supplies sent and scouts caught. Time cannot be paused.

You can switch from the menu (☰ → Solo or multiplayer…). Solo and each server keep their own save.

Good to know about multiplayer:

- A new city cannot be attacked by other players for 30 minutes, and neither can a city that has just been sacked. Attacking another player ends your own protection.
- Your city only moves forward while the game is open. Others can still attack you while you are away; they fight the defences you last had.
- Every player has their own copy of the computer lords, so what you do to one does not change it in anyone else's game.
- Your realm lives in the browser you play in. Playing on another device starts a new city.
- It is a game for friends: the server trusts what each player's browser tells it.

## Saving

Your game saves itself in the browser you play in. Come back to the same link on the same device to carry on. A game begun before the island grew carries on as it was, with the bigger island around it.

## On your phone

- **Android (Chrome):** open the link, then tap **Install app** (or ⋮ → **Add to Home screen** → **Install**). Highkeep gets its own icon and opens full screen.
- **iPhone or iPad (Safari):** open the link, tap **Share**, then **Add to Home Screen**.

On a computer, Chrome and Edge show an install button in the address bar, and the game menu (☰) has an install line when the browser allows it.

On Android the installed app shares its save with Chrome. On an iPhone the home-screen app keeps a save of its own, apart from Safari's.

## Running it yourself

The game needs Node.js; the multiplayer service needs Python 3.

    node serve.js                        # the game, at http://localhost:5173
    python server/highkeep_server.py     # the multiplayer service, at 127.0.0.1:8791

`serve.js` passes `/api/*` on to the service. Solo works without it, and also straight from the files (open `index.html`).
See [server/README.md](server/README.md) for putting the service on a server.
