# Tallow & Bone

A tabletop dungeon crawler for one to eight players. You design a painted figurine, move it across a
3D board, and throw the dice yourself. Between dungeons you are in Harrow, a small walled town with shops, a tavern
and people with problems. Claude is the dungeon master: it designs each dungeon, voices the
people you meet, and rules on anything you try that the cards don't cover.

![The square at Harrow, with its market stalls, fountain and townsfolk](docs/town.jpg)

![A fight in the Thornwood, with the line round everywhere the fighter can reach](docs/fight.jpg)

## Play

```sh
npm install
npm start          # http://localhost:3000
```

Set up a table, then send friends the page address (it carries the table code). Everyone plays on
their own screen. One player can also run several heroes.

To bring in Claude as the dungeon master, set `ANTHROPIC_API_KEY` before `npm start`
(`node --env-file=.env server/server.js` reads it from a `.env` file; see `.env.example`).
Without a key, a stock dungeon master uses ready-made dungeons and simple rulings.

The `public/` folder also works on its own on any static host: heroes share one screen, with the
stock dungeon master. Published as a claude.ai artifact with the `room` and `sample` capabilities,
the same files offer live multiplayer and Claude as dungeon master with no server.

## Town and dungeon

- **Harrow** is where every adventure starts and where you come back between dungeons. Click people to
  talk or trade, click a door to go in, and read the notice board to see what comes next. Gold buys
  potions, scrolls and relics. The boarded warehouse and the tavern cellar are worth a look.
- **Doors** can be plain, locked, barred or hidden. A locked door wants its key, a lockpick or a
  shoulder. A gate wants its lever. Searching a room may turn up a door in the wall, a trap or a
  loose stone.
- **Anything that glints** can be tried: altars, cocoons, caged prisoners, talking walls, cold camps.
  Each opens a card with choices and your odds, and you throw the die.
- **The ground matters**: shove foes into water, lava or a pit, and set light to powder kegs.

## How a turn works

- **Move**: one glowing line runs round every tile in reach. Click one and your mini walks there. Leaving a foe's side lets it
  swing at you unless you disengage.
- **Act**: click a foe, or play a card. One action and one bonus action each turn.
- **Throw**: the dice drop into your hand. Click, flick or press Space. d20 plus your bonus against
  armor class; advantage and disadvantage throw two.
- **Try anything**: type what your hero does. The dungeon master sets a check, you roll it, and the
  outcome goes through the same rules as everything else.
- **Bosses** mark tiles in red a turn before they strike.

Three dungeons, six themes, eight classes, five ancestries, levels up to 7. A dungeon is over when its
boss falls. Heroes act together by default; the host can choose rolled initiative instead.

## How it is built

| Path | What it does |
| --- | --- |
| `public/js/engine.js` | All the rules. No DOM, network or clock, so browser, server and tests run the same game |
| `public/js/data.js` | Classes, abilities, monsters, loot and themes: the file to edit for new content |
| `public/js/map.js` | Dungeons from a seed, the town, movement and line of sight |
| `public/js/encounters.js` | Things to investigate, riddles, townsfolk and shops: the file to edit for new ones |
| `public/js/dm.js` | What Claude is told, the checks on what it answers, and the stock dungeon master |
| `public/js/host.js` | Runs one table: commands in, results out, dungeon master when needed |
| `public/js/net.js` | Same-page, live-room and WebSocket connections |
| `public/js/look.js` | The choices in the figurine creator |
| `public/js/sculpt.js`, `anatomy.js`, `figures.js`, `scenery.js`, `scenery2.js` | Sculpting: every hero, monster and prop is modelled and painted in code, with no model files to download |
| `public/js/forge.js`, `sculpt-worker.js` | Casts those sculpts into meshes in background workers |
| `public/js/board.js`, `terrain.js`, `paint.js`, `post.js`, `dice.js` | The 3D table: stone, grass, water, light, finish and dice |
| `public/js/game.js`, `cards.js`, `app.js`, `ui.js` | Playing, encounter and shop cards, the map, lobby and title screen, shared helpers |
| `server/` | Static files, tables over WebSocket, and the Claude API call |

The dungeon master never changes the game directly. It answers in a fixed JSON shape, `dm.js` checks
every value against the current table, and the engine applies it.

## Hosting it

The server keeps tables in memory, so run a single instance. It needs WebSocket support, and TLS in
front of it for anything public. Anyone who can open the page can start a table and spend from your
API key: `MAX_TABLES` and `RULINGS_PER_MIN` (per table) set the limits. A spend limit in the Claude
Console is a good idea too.

The default model, set in `server/claude.js`, needs 30-day data retention on the API organization.
`CLAUDE_MODEL` changes it. If a safety check declines a scene, the request falls back to another
Claude model.

## Tests

```sh
npm test
```

Bots play full campaigns with one to eight heroes, and the network tests run eight players over a
lossy room and over real WebSockets. Every figure and prop is sculpted once and checked for a sound
mesh.

three.js is bundled under the MIT licence (`public/vendor/THREE-LICENSE.txt`). Class and ability icons
(`public/js/icons.js`) are by Lorc, Delapouite and contributors, from
[game-icons.net](https://game-icons.net), under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The rules are an
original d20 design, not affiliated with any published game.
