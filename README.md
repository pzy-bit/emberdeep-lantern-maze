# emberdeep-lantern-maze

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/pzy-bit/emberdeep-lantern-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/pzy-bit/emberdeep-lantern-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Emberdeep** is a lantern maze: your light is the only map. Collect every
◆ ember shard hidden in the dead ends to unlock the exit portal, while brass
gates shift the shortcuts on a countdown and the Gloom hunts you through
corridors you have already explored. Oil is sight, flares stun the hunter,
and a pick cuts through cracked walls — every level is larger, darker and
faster than the last.

- **Move** WASD / arrow keys, **dash** with Shift or Space (burns oil)
- **Mouse** aims the lantern beam; **click / F** throws a flare
- **E** picks through a cracked wall · **P** pause · **R** restart · **M** mute
- The side map fills in as you explore; the HUD counts time, steps, shards,
  hearts, oil and score on every run

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

The game is static files under `game/` with no build step and no network
requests: any static server pointed at `game/` plays it offline in a desktop
browser. `main.ts` is the competition hand-in program; it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json`.

## Layout

- `game/index.html` — page, HUD and side panel
- `game/src/maze.js` — seeded maze generation, gates, pathfinding
- `game/src/main.js` — game state, rules, input, levels, tools
- `game/src/render.js` — lantern-lit board and the filling map
- `game/src/audio.js` — synthesised WebAudio sound, no audio files
- `game/src/style.css` — layout and theme

---

<sub>Entered on [make.fun](https://make.fun/?ref=7crjabkc&utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
