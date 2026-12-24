# Testing

| Command | Covers |
|---|---|
| `npm run lint`, `npm run typecheck` | static checks |
| `npm test` | clock, input edges, geography against pyproj, settings and saves, campaign, web aiming, navigation, traffic and signals, traversal, combat, city pack format, tile generation and seams, real-geometry ledges, swing flow |
| `npm run preview` | production build served on port 3111 (needed by the browser suites) |
| `npm run test:e2e [filter]` | every default key, menus, persistence, focus loss, First Line from a fresh save, the other four levels, optional training, travel and map use without teleporting (`journey`), all three time trials, photo export, high contrast, simulated gamepad |
| `npm run test:perf` | scripted traversal; `SECS`, `PRESET`, `HOUR`, `WX`, `W`, `H` configure it |
| `node tests/e2e/leaks.mjs` | nine round trips between districts; resource counts must be flat |

Browser suites drive headless Chrome on the real GPU with real input events and assert on live simulation state.
Real-geometry unit tests generate their tiles from `public/city` with the same code the game uses.

What the story test does not prove: it respawns near each objective, so only the objectives are played, not the travel. `journey` covers
real travel, but only as far as the first roof of Dead Air. No first-time player has tested the game.
