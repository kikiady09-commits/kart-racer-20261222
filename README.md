# Lantern Bay Grand Prix

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/kikiady09-commits/kart-racer-20261222/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/kikiady09-commits/kart-racer-20261222/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

An original top-down kart racer on a lantern-lit coastal circuit at dusk,
built for the make.fun ["Make the best kart racer game"](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
bounty ($100 in USDC, 50 paid places).

You start 4th on an 8-kart grid at Lantern Bay — a harbour straight, a cliff
climb, the lantern market, pine esses and a beach run back to the chequers.
Three laps against seven rival drivers with rubber-banding AI, live
positions, a minimap, and glowing item lanterns to grab:

- **BOOST ▲** — a burst of flame and speed
- **SHIELD ◎** — a bubble that eats one ink slick or star barge
- **INK ●** — drop a slick behind you; whoever hits it spins out
- **STAR ★** — invincible, faster, and you barge rivals into a spin

Hold **SHIFT** through a bend to drift; release with the charge bar orange
for a drift-boost. Sand and grass slow you down, so keep it on the asphalt.

## Controls

| Action | Keys |
| --- | --- |
| Drive | ↑ ↓ ← → or W A S D |
| Drift | SHIFT (while steering) |
| Use item | SPACE or mouse click |
| Mouse steering | hold mouse button and point |
| Pause / mute / restart | P / M / R |

## Run it

The game is plain static files with no build step and no network requests —
every pixel is drawn with canvas paths and every sound is synthesized with
WebAudio. Serve the `game/` folder with any static server and open it in a
desktop browser:

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080
```

`main.ts` (Node 22, standard library only) is the make.fun entrypoint: it
copies `game/` and `screenshots/` to `$MAKEFUN_OUTPUT_DIR` (or `/output`)
and writes `dossier.json` with the vendored library in `vendor/`.

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

Deterministic stills of the real game (used for `screenshots/`) can be
staged with `?shot=grid`, `?shot=race`, `?shot=item` or `?shot=finish`.

## Layout

- `game/index.html` — the stage
- `game/src/track.js` — circuit spline, progress tracking, seeded RNG
- `game/src/world.js` — pre-rendered island scenery (sea, kerbs, lanterns…)
- `game/src/main.js` — race logic, AI, items, HUD, rendering
- `game/src/audio.js` — synthesized engine and effects
- `vendor/makefun-game.ts` — make.fun dossier library (kit copy, unchanged)

MIT licensed — see `LICENSE`.
