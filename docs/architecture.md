# Architecture

`src/ui` (React) owns menus, HUD, settings and accessibility. `src/game` owns everything else and never imports React.
They meet at `runtime/game.ts`: the UI calls `Game` methods, receives discrete events through `connect()`, and reads
a sampled HUD view. No per-frame value lives in React state.

## Frame

```text
DOM events -> InputBuffer
requestAnimationFrame (one owner: Game)
  FixedClock (60 Hz, at most 5 catch-up ticks; hit-stop scales the time fed in)
    combat.tick -> player.tick -> director.tick -> city.step -> physics.step -> events drained to audio/fx/camera
  interpolate poses -> camera -> streamer.update (time-budgeted) -> render -> HUD + telemetry
```

## Conventions

Metres, seconds, radians. +X east, +Y up, +Z south. Forward is -Z at yaw 0. World origin is Times Square
(-73.9855, 40.7580). Longitude/latitude exists only in the city packer and at the map boundary (`world/geo.ts`).
The render origin rebases every 1,536 m; simulation coordinates do not change.

## Modules

| Path | Responsibility |
|---|---|
| `runtime/` | lifecycle, fixed clock, event routing, dynamic resolution |
| `input/` | bindings, edge-exact per-tick snapshots, pointer lock with drag-look fallback, gamepad |
| `physics/` | Rapier static colliders and queries. No dynamic bodies |
| `character/` | state machine and swept move-and-slide (`mover.ts`); all hero movement goes through it |
| `traversal/` | anchor selection and scoring, rope constraint |
| `camera/`, `animation/` | follow rig with collision; procedural layered poses driven by simulation state |
| `combat/` | enemy state machines, hit detection, lock, tether capture; `webAim.ts` picks the web target for both the mark and the shot |
| `world/` | `gen/` builds tiles from packed city data in workers; streamer, road graph, traffic and pedestrians |
| `render/` | HDR pipeline, cascaded sun, facade/ground/prop materials, effects |
| `missions/` | mission data, director (progress, objectives, the one tracked destination), save format |
| `audio/` | fully synthesised sound and music |

## Campaign and navigation

- `save.done`, the list of completed mission ids, is the only record of progress. Locked, available and completed are derived from it; XP never unlocks a mission.
- `save.track` is the one chosen destination: a mission id, a map position or null. `Director.destination()` turns it, or the running objective,
  into the place the map, minimap, HUD marker and in-world column all show. `src/ui/navigation.ts` holds the shared icons and coordinate conversion.
- Saves stay at version 1. One without `track`, or with a locked or invalid one, falls back to the next story mission.
- The first completion pays XP once. Replays pay nothing. Failure and retry restart the current objective and touch nothing in the save.

## Invariants

- A rope exists only with an anchor on a tile that is resident **and** solid. The tile is pinned while in use.
- The hero never moves on a tile whose colliders are not ready: they are held still, then recovered after 6 s.
- `recover()` moves to the safe point before its tile is resident, because streaming follows the hero.
- An enemy wave counts as cleared only if it was actually spawned.
- `Game` start, stop and dispose are idempotent; GPU objects, workers, listeners and colliders are released.
