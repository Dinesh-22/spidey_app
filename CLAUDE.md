# spidey_app — Engineering Instructions

## 1. Mission and non-negotiables

Build an original third-person urban superhero action game in a realistic, explorable New York City. The core fantasy is fluid grappling, swinging between buildings, wall traversal, aerial acrobatics, rooftop parkour and responsive combat. The project name is an internal codename. Create an original protagonist, costume, narrative, enemies, UI, missions, effects, audio and animation; do not copy existing superhero games or copyrighted assets. Use licensed real-world geographic data and independently designed gameplay.

Priority: **feel > frame stability > world fidelity > breadth**. Deliver a playable vertical slice before expanding the city or mechanics. Do not confuse a visually impressive screenshot with a working game.

Read this file on startup. Read the relevant sections of `SKILL.md` before implementing gameplay. Inspect the actual repository before choosing libraries or changing its structure.

## 2. Technology and boundaries

- Next.js App Router, strict TypeScript, React, Three.js; use a client-only game canvas with dynamic loading and an SSR-safe shell.
- Prefer an imperative Three.js game runtime independent of the React render lifecycle. React owns menus, HUD, settings and accessibility; the runtime owns the simulation, renderer, world and input. Do not put per-frame data in React state.
- WebGL2 baseline; evaluate WebGPU as an optional measured upgrade, not a mandatory dependency or promise of faster rendering. Feature-detect, support fallback and do not use unsupported materials without a fallback.
- Prefer Rapier or an equivalent robust physics engine after validating character shape casts, CCD, constraints and performance. Do not run duplicate physics simulations.
- Use glTF/GLB, compressed textures (KTX2/Basis), mesh optimization and a pinned reproducible asset build pipeline. Audit licenses before importing models, textures, fonts, maps or animation.
- No cloud service, multiplayer, paid API or additional heavyweight engine by default. Keep geographically sourced world generation offline where practical; browser consumes preprocessed static chunks.
- Record installed package versions in lockfile; verify compatibility instead of guessing versions or APIs. Use one package manager.

## 3. Target folder organization

Adapt to existing code instead of moving working code for cosmetic reasons.

```text
spidey_app/
  CLAUDE.md
  SKILL.md
  app/                      # route shell, loading/error pages
  src/
    game/
      runtime/              # lifecycle, fixed clock, resource management
      input/                # bindings, action map, pointer lock, gamepad optional
      physics/              # queries, collision layers, body adapters
      character/            # player controller, state machine, animation
      traversal/            # grapple, swing, zip, wall run, parkour, glide
      camera/               # follow rig, collision, aim assistance
      combat/               # enemy state, hit detection, feedback
      world/                # geo transforms, tile streamer, spawn, terrain
      render/               # renderer, materials, lighting, LOD
      missions/             # original training and city activities
      audio/                # spatial playback, ambience
      telemetry/            # local performance metrics
      config/               # validated tunables and feature flags
    ui/                     # React HUD, menus, settings
    shared/                 # narrow cross-boundary contracts
  public/
    assets/                 # generated runtime-ready assets
    world/                  # manifests + streamed chunks, not raw GIS data
  tools/
    world-build/            # reproducible geodata preprocessing
    asset-build/            # compression and validation
  data/                     # local source inputs; large/raw files gitignored
  docs/
    architecture.md         # architecture and lifecycle
    controls.md             # generated/verified bindings
    world-data.md           # coordinate reference, provenance, licenses
    tuning.md               # measured mechanics and parameter rationale
    decisions/              # ADRs only for consequential decisions
  tests/                    # unit, integration, browser, perf fixtures
```

## 4. System contracts

Use explicit units: meters, seconds, kilograms, radians. Keep world up +Y; choose a consistent forward convention and document it. Geographic data uses lon/lat only at import and UI boundaries; transform into local metric coordinates before physics or rendering.

- Input emits actions and immutable per-tick snapshots (held, pressed, released, movement intent, look delta).
- Simulation advances authoritative player, enemies, physics and traversal at a fixed 60 Hz initially; render interpolates previous/current transforms.
- Locomotion state machine owns legal transitions. Animation reflects simulation; only explicitly authored root-motion moves may drive physics.
- World streamer publishes collider readiness before activating regions. Never select unloaded anchors or land on missing collision.
- Use typed interfaces for cross-module contracts. Avoid a universal mutable event bus or global singletons.
- Expose read-only HUD snapshots at low frequency and discrete events (damage, objective, state change).
- Runtime init/start/pause/resume/dispose must be idempotent. Clean up RAF, listeners, input capture, GPU resources, workers and physics objects on route change.

## 5. Simulation and render architecture

```text
DOM events -> InputBuffer -> fixed-step accumulator
  -> sample actions -> state transitions -> control intent
  -> physics / constraints -> contacts / combat -> snapshots
  -> interpolate -> camera -> render -> sampled HUD/perf metrics
```

Use elapsed seconds, not frame count; cap unusually large delta and limit catch-up steps (e.g. 5) to avoid spirals. Pause or safely reset timing on hidden tabs. Avoid double simulation during React strict-mode mounts. One owner for the animation frame loop. Keep physical and visual transforms separate. Test gameplay at 30, 60, 120 FPS and irregular frame times.

## 6. NYC data & art policy

Inventory the user's existing data first. Do not redownload datasets unnecessarily. For each source record provider, license, attribution, retrieval date, geographic coverage, CRS, schema and quality limitations. Suitable inputs may include NYC open-data footprints, roads, terrain, and openly licensed map/material data, subject to their actual licenses. Open-data geometry is not automatically accurate or unrestricted.

Preprocess buildings, roads, water, bridges and terrain into stable, versioned spatial tiles. Convert heights carefully; distinguish missing heights from zero. Infer building heights only with declared, deterministic fallbacks. Keep relative ground elevations consistent. Preserve prominent city geography without claiming survey-level accuracy. Create original facades from reusable materials; avoid unlicensed branded storefront textures.

## 7. Performance acceptance targets

Initial desktop reference: user's RTX 4060 8 GB, 1080p, after recording CPU/browser/OS and build mode. Targets are budgets, not measured claims:

- 60 FPS target (16.67 ms frame interval); measure median and p95 frame time on scripted traversal.
- Initial steady-state CPU simulation <4 ms and GPU render <12 ms where measurable; optimize actual bottleneck.
- Aim for <250 visible draw calls in the vertical slice, negotiate after profiling. Maintain budgets for triangles, textures, shadows, memory and collider density.
- Stream ahead of traversal velocity; prefetch in likely travel direction and cancel stale jobs. Bound resident chunks, concurrent requests and disposal.
- Instancing, material sharing, spatial culling, simplified colliders, LOD/hysteresis, texture compression, shadow distance, dynamic pixel ratio and optional reduced post-processing.
- No avoidable allocations in hot loops. Reuse vectors and buffers selectively; profile rather than prematurely pool everything.
- Test 20-minute continuous movement for leaked GPU/CPU resources and tile churn.

Do not block the main loop with GIS parsing, large synchronous mesh generation or JSON processing. Offload appropriately to workers/offline build. Pin quality presets and produce repeatable measurements.

## 8. Development sequence and gates

1. **Boot:** install minimal stack; create lifecycle-safe canvas, coordinate conventions, debug metrics, loading/error states; verify keyboard and camera.
2. **Playground:** original placeholder hero, simple city blocks, fixed-step capsule movement, jump, collisions, camera.
3. **Core feel:** physics-driven swing, attach/release, selection feedback, recovery. Tune and test before city expansion.
4. **Traversal depth:** second grapple, zip, wall cling/run, climb, vault, air control and landing. Add robust state transitions.
5. **World:** ingest a small NYC district, stream chunks, align terrain/roads/building colliders, validate fast movement and boundaries.
6. **Visual polish:** original rig, layered animation, PBR, road markings, environmental variation, lighting, sound and scalable graphics.
7. **Action loop:** original enemies, training drills, objective markers, missions, checkpoint recovery and accessibility settings.
8. **Expansion:** extend verified tile pipeline to broader NYC coverage; add regions progressively. Release only after regression and performance checks.

Every phase must end in a playable state, with a short objective acceptance record. Do not implement all mechanics simultaneously or leave the main branch broken.

## 9. Engineering workflow for Claude Code

- Inspect existing project, package scripts, docs and git status. Preserve user changes.
- For a substantial feature, write a short plan: outcome, files, risks, tests, acceptance criteria. Choose the smallest vertical implementation.
- Use named tunables instead of magic constants, document rationale and centralize defaults by system.
- Prefer focused modules and pure functions for math, selectors, transitions and geo transforms. Do not invent abstractions without multiple concrete users.
- Handle missing assets, failed downloads, unsupported GPUs, WebGL context loss, pointer lock denial and unloaded world regions gracefully.
- Use narrow file searches, read relevant snippets, avoid dumping generated GIS assets or lockfiles to model context. Reuse docs; update them only for lasting changes.
- Use existing tools and scripts before adding dependencies. No fabricated test results, fake benchmark numbers, or claims of functionality based solely on code review.
- Use original or properly licensed temporary placeholders and label unfinished mechanics. Never hide failures with disabled tests or catch-all exception suppression.
- Do not push, deploy, overwrite user work or run destructive commands without explicit permission. Create concise commits when requested; keep generated gigabyte-scale data out of git.

## 10. Standard verification and delivery

Configure scripts for lint, typecheck, unit tests, integration tests, browser smoke tests, production build and performance replay. Use the repository's package manager and run the actual scripts, e.g. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` once configured. Ensure fresh-install reproducibility. CI should run these gates without raw map downloads.

Unit test input edges, state transitions, anchor selection, math, frame-rate invariance and coordinate transforms. Integrate physics and streaming under deterministic seed. Use browser smoke tests for start/pause/resume, controls, loading, settings and recovery. Use scripted input replay and collect metrics; manually test feel.

For each change report: player-visible change; key files; tests actually run and results; measured performance if applicable; limitations; next action. Do not claim that an untested flow works.

## 11. Definition of done

A feature is complete when usable in-game, respects collisions and state invariants, has animation/camera feedback, works with remapped controls, has appropriate automated/manual verification, stays inside measured budgets, disposes resources and is documented. Original artwork, data provenance and accessibility are release requirements.

## 12. First execution instruction

Start by inventorying the existing repository and NYC inputs. Build a tiny, performant playground with a functional third-person capsule controller and swing prototype. Focus on traversing several blocks smoothly before integrating the complete NYC dataset. Follow SKILL.md for the detailed mechanics and control contract.
