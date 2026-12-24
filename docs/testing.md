# Testing

| Command | Covers |
|---|---|
| `npm run lint`, `npm run typecheck` | static checks |
| `npm test` | clock, input edges, geography against pyproj, settings and saves, missions, traffic, traversal, combat, city pack format, tile generation and seams, real-geometry ledges, swing flow |
| `npm run preview` | production build served on port 3111 (needed by the browser suites) |
| `npm run test:e2e [filter]` | every default key, menus, persistence, focus loss, training, story missions, all three time trials, photo export, high contrast, simulated gamepad |
| `npm run test:perf` | scripted traversal; `SECS`, `PRESET`, `HOUR`, `WX`, `W`, `H` configure it |
| `node tests/e2e/leaks.mjs` | nine round trips between districts; resource counts must be flat |

Browser suites drive headless Chrome on the real GPU with real input events and assert on live simulation state.
Real-geometry unit tests generate their tiles from `public/city` with the same code the game uses.

What the story test does not prove: it respawns near each objective, so only the fights and relays are played, not the travel.
