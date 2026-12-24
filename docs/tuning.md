# Tuning

Values are in `src/game/config/tunables.ts`. Only non-obvious choices are explained here.

| Parameter | Value | Why |
|---|---|---|
| Gravity | 21 m/s² (x1.12 falling) | 9.81 makes building-scale arcs feel weightless; this keeps a swing near 2 s |
| Run / sprint | 7 / 11.5 m/s | Sprint must be worth using without rivalling swinging |
| Swing soft / hard cap | 46 / 62 m/s | Drag rises past the soft cap; the hard cap bounds sweeps and streaming |
| Rope reel | 15 m/s, 0.7 s ramp | Raises the arc bottom above the street without a visible yank |
| Low attach (< 7 m) | 13.5 m/s kick, 34 m/s reel | See below |
| Heading control | 30 m/s² lateral | Rotates velocity without adding energy; counters the sideways pull of facade anchors |
| Race gates | 24-32 m high, ±15 m | Placed from the measured swing height below |
| Slingshot | 20-44 m/s, at least 0.35 rad up | A level reticle still clears the street; full charge matches swing speed |
| Web aim assist | 0.13 rad past the target's edge; an anchor needs 0.06 rad better aim than an enemy | Forgives a near miss at 20 m without taking a shot aimed elsewhere |
| Web range | 55 m | Reaches a circling drone from anywhere on the roof |
| Rescue timers | 150 s | The bot needs under 10 s; the timer adds urgency, not difficulty |
| Damage after a knockdown | x0.7 each time, down to x0.35, until the objective ends | A stuck player gets through without a difficulty menu |
| Line shots | 3 hits in 5 s bind | Ranged option that is slower than melee; heavies need 6 |
| Perfect-dodge focus | 0.35x for 0.9 s | Long enough to answer with a launcher |

## Measurements (scripted: hold, release on the rise)

- Height over the street on 7th Avenue: p5 5.6, p25 19.9, median 31.2, p75 33.5, p95 37.6 m.
- Street launch: sprint, jump, swing failed at **0 of 5** real locations before the low-attach change (the arc scraped the
  road after about 0.27 s and dropped the line). The regression test now requires at least 4 of 5.
- Bot times using swing, boost and jump release: Avenue Run 50.2 s (gold 62), Park South Loop 62.6 s (gold 72, one assist),
  Garment Descent 72.8 s (gold 88, one assist). Gold may be too generous for skilled players.

These are bot measurements. Feel has not been judged by a human player; that is the most valuable next input.
