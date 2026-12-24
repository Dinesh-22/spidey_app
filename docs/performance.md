# Performance

## Issue 2: city realism, 2026-12-24

Same machine as below, production build on localhost, identical camera positions, time and weather. "Before" is commit `eb2a8ed`.

High preset, 1600x900, RTX 4060 Laptop:

| View | Frame p50 / p95, before | after | GPU ms, before | after | Draw calls, before | after | Triangles M, before | after | Heap MB, before | after |
|---|---|---|---|---|---|---|---|---|---|---|
| street-day | 16.7 / 16.7 | 16.7 / 16.7 | 3.75 | 4.27 | 284 | 294 | 3.23 | 3.56 | 213 | 239 |
| cross-day | 16.7 / 16.8 | 16.7 / 16.8 | 5.48 | 5.09 | 255 | 262 | 2.83 | 3.18 | 212 | 238 |
| roof-day | 16.7 / 16.8 | 16.7 / 16.7 | 5.51 | 5.63 | 282 | 286 | 3.09 | 3.37 | 227 | 237 |
| skyline-day | 16.7 / 16.7 | 16.7 / 16.7 | 5.79 | 5.78 | 304 | 314 | 3.25 | 3.52 | 222 | 241 |
| street-rain | 16.7 / 16.7 | 16.7 / 16.8 | 5.76 | 6.04 | 307 | 317 | 3.39 | 3.71 | 229 | 240 |
| street-night | 16.7 / 16.8 | 16.7 / 16.8 | 5.77 | 5.87 | 305 | 315 | 3.37 | 3.68 | 238 | 235 |
| roof-night | 16.7 / 16.7 | 16.7 / 16.7 | 5.57 | 5.56 | 286 | 290 | 3.14 | 3.42 | 225 | 252 |

Low preset, same views:

| View | Frame p50 / p95, before | after | GPU ms, before | after | Draw calls, before | after | Triangles M, before | after | Heap MB, before | after |
|---|---|---|---|---|---|---|---|---|---|---|
| street-day | 16.7 / 16.8 | 16.7 / 16.8 | 3.6 | 4.03 | 269 | 276 | 2.72 | 3.06 | 230 | 238 |
| cross-day | 16.7 / 16.7 | 16.7 / 16.7 | 3.89 | 4.13 | 240 | 247 | 2.37 | 2.66 | 217 | 242 |
| roof-day | 16.7 / 16.8 | 16.7 / 16.7 | 3.05 | 4.23 | 267 | 274 | 2.65 | 3.02 | 218 | 230 |
| skyline-day | 16.7 / 16.7 | 16.7 / 16.8 | 4.18 | 3.82 | 289 | 296 | 2.82 | 3.12 | 236 | 233 |
| street-rain | 16.7 / 16.7 | 16.7 / 16.7 | 3.62 | 4.18 | 292 | 302 | 2.86 | 3.22 | 236 | 249 |
| street-night | 16.7 / 16.7 | 16.7 / 16.7 | 4.68 | 4.52 | 290 | 300 | 2.84 | 3.18 | 239 | 243 |
| roof-night | 16.7 / 16.8 | 16.7 / 16.7 | 4.19 | 4.03 | 274 | 278 | 2.7 | 3.07 | 225 | 239 |

40 s scripted swing (`SECS=40 npm run test:perf`, High, 1080p):

| Measure | Before | After |
|---|---|---|
| FPS | 58.3 | 60 |
| Frame p50 / p95 / p99 / max | 16.9 / 22.2 / 48.2 / 131.3 ms | 16.8 / 21.8 / 25.0 / 35.8 ms |
| Missed refreshes | 43 of 2,186 | 22 of 2,250 |
| GPU mean / p95, sim mean | 6.01 / 6.64 ms, 1.30 ms | 5.55 / 6.56 ms, 1.26 ms |
| Draw calls mean / max | 298 / 330 | 304 / 337 (target 250: **missed** by both) |
| Triangles mean / max | 3.18 / 3.46 M | 3.35 / 3.63 M |

The "before" replay may have shared the machine with other work, so read its worst frames with care. It failed the 1% missed-refresh check.

**Intel GPU: about 10% slower.** `low` with automatic scaling at 1080p over 7th Avenue, two alternating runs each: 31.1 and 33.5 FPS before,
28.3 and 29.5 after. The median frame is 33.3 ms in all four, but p95 went from 33.4 to 50 ms. GPU time went from about 17 to 20 ms, spread
over new street furniture, fuller trees and shading. The 30 FPS target is met at the median and missed at the high percentiles.

What keeps the cost down: parked cars use a simplified model past 60 m and one shared shape past 130 m, moving cars a simplified model past 45 m,
and Low draws small fittings to half distance. Before this issue parked cars kept full detail to 110 m, but with a third of the triangles.

Download: JavaScript grew from 2,090 to 2,124 kB gzipped over all chunks. City data is unchanged at 50 MB, about 5 MB of it before play.

## Tiles generated in the browser, 2026-12-24

High, 1080p, RTX 4060 Laptop, production build on localhost. One 40 s scripted run (`SECS=40 npm run test:perf`), not a repeat of the 20-minute soak.

| Measure | Result |
|---|---|
| Frame p50 / p95 / p99 / max | 16.7 / 20.6 / 22.9 / 28.5 ms |
| Missed refreshes | 6 of 2,251 |
| GPU mean / p95, sim mean | 5.12 / 5.69 ms, 0.78 ms |
| Draw calls mean / max | 304 / 332 (target 250: **missed**) |
| Page open to menu ready | 4.2 s, 5.6 MB of city data |
| Generating one 256 m tile (Node, one thread) | 14-100 ms |

p95 is about 2 ms above the runs below, which used pre-built tiles. `leaks.mjs` passes: counts are flat from the second round trip.

## Lag investigation, 2026-12-24

**Cause.** This laptop runs PRIME `on-demand`, so an ordinary browser window renders on the Intel GPU, not the RTX 4060. The page asks for
the fast GPU, but Chrome on Linux does not switch. Earlier figures in this file forced the NVIDIA GPU and so never showed the problem.
The scene was also geometry-heavy (6.4 M triangles on every preset), and the automatic scaler only lowered resolution, which was not the bottleneck.

| Intel GPU, 1080p, fixed view over 7th Avenue | Before | After |
|---|---|---|
| Triangles | 6.4 M | 3.1 M |
| High | 13.8 FPS, GPU 55.9 ms | 15.8 FPS, GPU 43.0 ms |
| Low | 21.4 FPS, GPU 31.6 ms | 31.3 FPS, GPU 17.4 ms |
| High with the automatic governor, after 20 s | not available | 33.0 FPS |

**Fixes.** `npm run play` opens the game on the NVIDIA GPU. Distant props, cars, trees and pedestrians use low-detail models, and skyline terrain
is sampled at half density. The governor sheds MSAA, AO, shadow size, bloom and crowd before resolution. A first run on processor graphics starts on Low.
`GPU=integrated node tools/gpu-bench.mjs` repeats the Intel measurement. The Intel GPU still does not reach 60 FPS. The tables below predate these changes.


Machine: Intel i7-13620H, RTX 4060 **Laptop** GPU, driver 580.196.07, Linux 6.8, headless Chrome (Vulkan), production build.
Scene: scripted swinging uptown from Times Square at 1920x1080, dynamic resolution off. Runs of 17-40 s, 2026-12-24.
Display-capped at 60 Hz, so FPS shows only that the budget held; GPU time shows the headroom.

| Preset, scene | FPS | Frame p50 / p95 / p99 ms | Missed refreshes | GPU mean / p95 ms | Sim ms | Draw calls mean / max | Triangles |
|---|---|---|---|---|---|---|---|
| Low, 16:24 clear | 60 | 16.7 / 18.6 / 20.7 | 0 of 871 | 4.7 / 5.8 | 0.69 | 251 / 259 | 5.1 M |
| Medium, 16:24 clear | 60 | 16.7 / 18.7 / 19.9 | 0 of 871 | 5.6 / 5.9 | 0.83 | 261 / 268 | 5.6 M |
| High, 16:24 clear | 60 | 16.7 / 18.4 / 20.0 | 0 of 2,251 | 5.7 / 5.9 | 0.98 | 257 / 270 | 6.2 M |
| High, 21:00 rain | 60 | 16.7 / 18.9 / 20.3 | 0 of 871 | 5.7 / 5.9 | 0.99 | 265 / 271 | 5.9 M |

- Simulation and GPU are inside their budgets (4 and 12 ms).
- Draw calls are **slightly over** the 250 target on every preset.
- GPU times barely differ between presets. The GPU probably lowers its clock when idle time is available, so these
  figures understate the difference; an uncapped run is needed to compare presets properly.
- Limiting prop shadows to 170 m cut High from 11.4 M to 6.2 M triangles and GPU time from 7.0 to 5.7 ms.
- Leaks: over nine round trips Times Square - Central Park, textures (94), geometries (208), colliders (2,556) and tiles (42) were identical.
## 20-minute soak (High, 1080p, full five-borough world)

| Measure | Result |
|---|---|
| Distance | 16.73 km, 3 waypoints, 62 detours round buildings |
| Frame p50 / p95 / p99 / max | 16.7 / 18.8 / 19.8 / 23.2 ms |
| Missed refreshes | 3 of 71854 |
| GPU mean / p95, sim mean | 5.71 / 5.94 ms, 1.17 ms |
| Draw calls mean / max | 275.34 / 323 (target 250: **missed**) |
| Triangles mean / max | 6.68 / 7.49 M |
| Heap first / last sample | 273 / 286 MB |
| Recoveries, failed tiles, dropped ticks | 0, 0, 2 |

Two earlier attempts failed. The first exposed a shoreline respawn loop in the game (fixed). In the second the test bot, which could not turn,
was pinned against buildings; it now detours, and the test fails if it cannot get free. The preset table above predates the full city.
Texture and geometry counts rise as skyline tiles (156, always resident) are first drawn, then level off.

**Limit of this evidence.** Resident tiles and colliders are identical in every sample from 605 s on: for roughly the second half the bot kept
moving but stayed in one neighbourhood, making detours. The run therefore shows 20 minutes of stable play and about 10 minutes of real tile churn.
Repeated churn is covered separately by `leaks.mjs`. A bot that can navigate round blocks would give a stronger test.
