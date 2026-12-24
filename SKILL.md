---
name: urban-superhero-gameplay
description: Design, implement, tune, test and optimize an original Three.js urban superhero game, including physics-driven swinging, aerial traversal, wall locomotion, combat, camera, NYC streaming, animation and responsive controls.
---

# Urban superhero gameplay implementation skill

Use this skill after reading CLAUDE.md. All mechanics below are original design requirements and starting tunables, not a specification to reproduce another game. Build distinctive animation, character, HUD, sounds, missions and world presentation. Verify outcomes with gameplay, not screenshots.

## 1. Gameplay loop and world scale

The player navigates an open urban environment, gains momentum with grappling lines, transfers to walls and rooftops, discovers training challenges and takes on original hostile encounters. Prioritize continuous control and expressive movement. All mechanics should connect naturally without a loading screen or forced cinematic when switching modes.

- World units: meters; time: seconds; gravity initial tuning 9.81 m/s² (adjust for feel only with recorded rationale).
- Character capsule starting height 1.75 m, radius 0.30 m; adapt to rig.
- Walk/jog ~3–7 m/s; sprint ~10 m/s; aerial controlled speed cap starting 35 m/s, with a separate higher swing safety ceiling if needed.
- Fixed physics step 1/60 s; interpolate render poses. Use swept queries and CCD for fast movement.
- Keep collision, ground detection, intent, velocity and visual pose separate.

Defaults in this file are provisional. Playtest and tune as a coordinated system.

## 2. Keyboard and mouse contract

Use action identifiers, not hardcoded keys in individual controllers. Rebind every gameplay action; present contextual prompts from the binding map. These defaults are a proposed desktop layout.

| Default | Action | Context |
|---|---|---|
| W/A/S/D | move / steer | camera-relative on ground; projected onto wall; aerial influence in flight |
| Mouse | orbit / aim | pointer-lock game camera |
| Space | jump | grounded; wall kick while attached; swing release when swinging |
| Hold Space | charged jump | grounded, after short threshold; release to launch |
| Left Shift | sprint / momentum boost | ground sprint, bounded air/swing pump |
| Hold RMB | primary grapple swing | acquire valid anchor, hold rope |
| Release RMB | release primary tether | preserve velocity |
| Q (hold/release) | secondary grapple | transfer or dual tether if allowed; release secondary |
| E | zip to point | valid aim target / perch |
| F | interact / perch | context action only |
| C | wall cling / detach | near grippable surfaces |
| Ctrl | crouch / slide | grounded; slide with sufficient speed |
| Left Alt | air brake / precision descent | airborne; remappable |
| G | glide / retract | airborne, mutually exclusive with active tether initially |
| R | quick recovery | confirm if mission penalty applies |
| LMB | strike | combat; no action when a menu is open |
| X | launcher attack | combat |
| V | dodge | directional, fallback away from locked target |
| T | tether capture ability | aim at valid enemy |
| Tab | target lock/cycle | combat target |
| Z | aerial trick | airborne and safe |
| M | map | pause or safe overlay |
| O | photo mode | standalone single-player pause |
| Esc | pause / release pointer lock | always available |
| F3 | debug HUD | development only |

Avoid relying on an OS-reserved shortcut: support alternate bindings for Alt/Tab/F keys. On pointer lock denial show a click-to-focus prompt; do not trap the cursor. Clear held buttons on blur, visibility change, pause and controller disconnect. Do not intercept browser navigation or keyboard input while forms are focused.

Implementation: InputBuffer stores held actions and edge events with timestamps. Each fixed tick consumes edges exactly once; accumulate mouse relative motion, normalize diagonal input and clamp analog magnitudes. Resolve contextual actions by state (e.g. Space releases a rope before starting a new jump). Support aim sensitivity, invert Y, toggle/hold grapple option, remap conflict UI and optional gamepad deadzones.

## 3. Locomotion state machine

Model primary states explicitly: Grounded, Sprint, CrouchSlide, Jump, FreeFall, Swing, Zip, WallCling, WallRun, WallClimb, Vault, LedgeGrab, Glide, Perched, Landing, Stunned, Recovering. Combat is an overlay with grounded/aerial variants and explicit movement locks, not a second conflicting movement controller.

| Transition | Guard | Effect |
|---|---|---|
| Grounded → Jump | ground contact or coyote time, jump edge | upward impulse once |
| Air → Swing | valid loaded anchor and tether intent | create constraint; retain velocity |
| Swing → FreeFall | release, invalid anchor, break/recovery | remove constraint; preserve tangential velocity |
| Air → Zip | valid visible target, cooldown ready | bounded acceleration toward arrival zone |
| Air → WallCling | C + reachable wall contact | align to normal; remove inward velocity |
| WallCling → WallRun/Climb | directional input and clear surface | wall-plane motion |
| Wall → Jump | jump edge | outward/upward impulse |
| Grounded → Vault | low obstacle and clear landing | collision-aware vault path |
| Air → LedgeGrab | reachable ledge and clear body | controlled grab and climb |
| Air → Glide | G, no active tether, clear state | bounded glide forces |
| Air → Landing | valid floor contact | absorb downward speed; choose soft/hard landing |
| Any → Recovering | invalid world position, manual recovery or defeat | safe loaded checkpoint and reset |

State entry/exit owns timer, constraints, collision flags and animation cues. Maintain invariants: no rope without valid anchor; no grounded state without support (except short grace); no CCD bypass for cinematic movements; no contradictory slide/wall states. State changes priority: safety/contact > explicit release > attach/zip > locomotion > tricks. Use short input buffers (~120 ms) and coyote time (~100 ms) as starting values. Add guards for transitions on the same tick.

## 4. Ground locomotion and jumping

1. Project camera forward/right onto horizontal plane; build normalized motion direction.
2. Accelerate toward desired speed with tuned acceleration/deceleration; preserve momentum on slopes and transitions.
3. Use capsule sweeps and contact sliding, step-up only within configured height, slope limit starting 45°, grounded snap within a small range.
4. Apply gravity in air and a single jump impulse. For variable jump height, reduce upward velocity on early release; for charged jump, define a separate holding threshold and capped charge.
5. Ground rotation follows movement with damped turn rate; animation speed follows physical speed.
6. Landing class comes from vertical speed and contact normals; heavy landing has brief controllable recovery. Never teleport through floor.

Test slopes, stairs, low ceilings, seams, thin barriers, reversed input, ledges, 30/60/120 FPS and dropped frames.

## 5. Grapple anchor selection

Anchor acquisition must be predictable and grounded in the world.

- Generate candidate sockets from loaded building facades, roofs, structural edges and authored supports. Exclude water, sky, non-grippable surfaces, disabled colliders and unstreamed chunks.
- Query a spatial index, not every building. Use an aim ray plus a cone of nearby candidates.
- Start with 10–85 m distance, positive elevation preference, ~45° aim cone; permit wider assist only when clearly indicated.
- Filter by line-of-sight ray/sphere cast, body clearance and anchor lifetime. Avoid roofs obstructed by their own facade. Keep stable IDs tied to chunk lifetime.
- Score with normalized direction alignment, usable elevation, forward travel, distance and visibility; choose deterministic tie-breaker. Penalize backward anchors unless intentionally aimed. Hysteresis prevents aim flicker.
- Show subtle reticle feedback (valid/invalid/selected). On failed attachment do not yank or freeze the player; provide feedback and remain in current state.
- Pin active anchor tiles, or gracefully release before eviction. Never attach to arbitrary floating points merely to make swinging possible.

Unit-test score ordering, obstructions, missing candidates, unload and deterministic ties.

## 6. Physics-driven swinging

Represent a tether as anchor A, rope length L, player position P and velocity V. A rope can pull but cannot push. Use the physics engine's unilateral distance constraint if supported; otherwise build a stable correction integrated with collision solving.

Conceptual equations:
- r = P − A; d = |r|; n = r / d.
- When taut (d > L within tolerance), correct excess length in a collision-aware solver and remove outward radial velocity max(dot(V,n),0). Keep tangent motion.
- While slack, gravity and air controls act normally.
- Gravity accelerates downward. Apply bounded input acceleration projected onto the tangent plane when taut; no infinite energy injection.
- Reel in/out with limited rate and minimum length; reject reel-in positions blocked by geometry.
- On attach, choose length near actual distance; ramp tension briefly rather than teleporting.
- Release removes constraint while retaining physical velocity; optional small bounded accessibility assist is explicitly configurable.

Initial controls: RMB hold, release to detach; Shift adds bounded momentum; WASD steers. Preserve the feel of a pendulum: acceleration toward bottom, momentum-driven rise, sensible arc and natural release. Use speed-dependent drag and clamp only pathological values. Rope visual is not the solver: render a lightweight sag approximation when slack and a near-straight line under tension; update attachment to original hand rig. Avoid a per-segment dynamic rigidbody chain unless profiling justifies it.

### Obstructions and double grapple

MVP: test rope path each tick or at a bounded cadence; when a blocker persists, safely release with feedback. Do not let a rope continue pulling through a building. Later consider a bounded, stable set of contact pivots with hysteresis; each pivot must be validated and collision-aware. Do not implement wrapping before simple swinging is reliable.

Second tether: Q selects a distinct validated anchor. First implement intentional transfer (attach new line before releasing old line). Optional dual constraint mode needs iterative solving, geometric feasibility checks, tension limits and a deterministic escape when anchors conflict. Never silently combine independent positional corrections that fight each other. Two ropes may not produce uncontrolled launch speeds.

### Swing tests

- Swing across at least three blocks using only valid anchors.
- Release near bottom, ascending arc and apex; test continuity of velocity.
- No tether extension beyond configured solver tolerance after convergence in unobstructed scenes.
- Verify collision during high-speed arc, thin building corners, low altitude, denied attachment, chunk eviction and pause/resume.
- Replay identical fixed-tick inputs at variable render rates; compare final position/velocity within documented numerical tolerances.
- Test no-input energy behavior separately from intentional pumping.

## 7. Zip, perch, wall traversal and parkour

### Zip
Use E to select a reachable visible point. Compute approach path with capsule casts. Accelerate toward a safe arrival zone using capped acceleration and speed (initial 25–35 m/s); decelerate before contact. Preserve a controllable carry-through if player cancels. Do not lerp through solids. If target disappears, abort to free fall. Perching uses a valid surface, footprint size, headroom and approach visibility; ease into stable crouched pose and allow jump away.

### Wall cling/run/climb
Use capsule contact and multiple short rays to determine a stable wall normal; avoid floor/ceiling misclassification. Project movement onto wall tangent/up directions. Maintain modest inward adhesion without penetrations. Use clear-ahead surface tests, normal smoothing, angle thresholds for corners and a grace timer for tiny seams. If no supporting wall, detach. Rotate the original rig to wall orientation, but do not let visual rotation change the capsule unsafely. Wall run speed starts 8–12 m/s, climb 4–6 m/s. Apply wall jump outward plus up, with brief reattach cooldown. Ceiling crawl is optional after vertical and sloped surfaces are robust; use explicit orientation and transitions, not automatic gravity inversion.

### Vaults and ledges
Probe forward, top and landing with distinct casts. Permit vault only when obstacle height, depth, target floor and headroom meet bounds. Follow a collision-checked parametric curve or controlled velocity. Ledge grab needs an edge, reachable hands, free torso and valid occupancy on top; climb with a swept body. If blocked, hang or fall without penetration. On rooftop edge, allow natural jumps, no forced automatic vault into unknown terrain.

### Aerial control and glide
Use modest horizontal acceleration, bounded air brake and speed-dependent damping. Aerial tricks are visual additive rotations only unless explicitly designed otherwise. Exit trick early for contact/attachment. Optional original gliding equipment reduces fall rate while retaining momentum, uses bank angle and bounded forward acceleration; no infinite altitude gain. G toggles, RMB can retract glide and attach only if valid. Landing cancels all incompatible states.

## 8. Camera and presentation

Create a damped third-person camera rig: target near chest, follow offset behind player, shoulder offset in aim mode, adjustable distance. Update after simulation interpolation and before render. Mouse controls yaw/pitch with configurable sensitivity, clamp pitch, no obligatory auto-spin.

- Start orbit distance 5.5 m, height offset 1.6 m, FOV 68°; smoothly increase by up to ~12° with speed.
- Use sphere cast from focus to desired camera position; shorten immediately to avoid clipping, recover gradually when clear. Fade obstructing nearby mesh only with a tracked reversible material strategy.
- Add bounded look-ahead based on velocity and forward arc, subtle banking while swinging, gentle camera shake only for impacts. Avoid nausea-inducing horizon roll and abrupt FOV shifts.
- Combat lock biases framing, never steals all movement input. Pause/photo mode restores gameplay camera cleanly.
- Provide reduced-motion/zero shake/disable dynamic FOV and roll settings.

Test narrow alleys, rooftops, wall runs, sudden direction changes, low-ceiling swings, mouse blur and camera inside geometry.

## 9. Animation system

Use original rig and licensed clips or custom animations. Required initial clip categories: idle, movement blend, sprint, jump start, rise, fall, soft/hard land, swing attach, arc/pump, release, wall cling/run/climb, vault, ledge grab/climb, zip, glide, dodge, strikes and hit reactions.

Use animation mixer and a layered state graph; speed/direction blends, crossfades, optional additive poses for lean and aim; keep simulation authoritative. Avoid sudden pose discontinuity on swing release. Align hands to anchor line with limited IK, feet to surfaces with optional IK; prevent stretch and flicker. Footstep and impact events follow actual contacts or validated animation markers. Combat active windows are explicit simulation-time intervals, with animation cues synchronized to them. Update expensive IK/animation at distance-dependent rates for NPCs. Use animation LOD and share assets, not mutable mixer state, across instances.

## 10. Original combat and abilities

Build combat after reliable movement. Use readable enemies and original VFX: training drones, rooftop sentries or fictional adversaries. Core loop dodge → strike → launch → aerial follow-up → tether capture → recovery.

- Combat target selection uses camera direction, angle, distance, visibility and threat with hysteresis. Lock-on supports cycling and clear disengagement.
- Define each attack via data: windup, active, recovery, cooldown, damage, allowed states, range, hit shape, cancel conditions, resource cost and reaction.
- Use swept capsule/sphere overlap or narrow-phase queries on fixed ticks. Keep per-attack hit IDs so one intended strike cannot apply damage every frame.
- Light strike combo uses a short input buffer; launcher applies bounded upward impulse; air strike steers toward a target within reach, not through walls.
- Dodge prioritizes direction intent and validated movement space. Invulnerability, if included, is time-bounded and separate from visual animation.
- Tether capture uses valid enemy line-of-sight, finite charges or cooldown; effects expire and are released on enemy defeat/despawn. Do not let crowd control become permanent or conflict with swing constraints.
- Enemy state machine: idle, patrol, detect, approach, telegraph, attack, recover, stagger, retreat, defeated. Give visible/audio telegraphs and reaction windows. Limit simultaneous active attackers and use simple local avoidance.
- Combat effects: restrained impact sparks, sound, readable hit feedback, brief optional hit stop (without desyncing timers). No unnecessary gore.
- Test miss, blocked attack, multiple targets, target despawn, simultaneous action, dodge timing, airborne-to-wall transitions, enemy fall and checkpoint reset.

Optional progression: cosmetic unlocks, original skills and route medals; do not introduce monetization or multiplayer by default.

## 11. NYC geographic pipeline and streaming

### Offline preprocessing

1. Inventory existing user files, licensing and schemas; choose local origin and projected metric CRS suitable for NYC. Transform lon/lat consistently into local X/Z coordinates; verify axis orientation with known landmarks, elevations and distances.
2. Clean polygons (holes, multipolygons, winding, invalid geometry); deterministic fallbacks for missing height, roof style and source IDs.
3. Build terrain/water/roads/bridges and building meshes; preserve holes where needed, avoid z-fighting, support negative elevation only where legitimate.
4. Generate low-complexity colliders separate from detailed visual mesh. Preserve critical traversal faces and roof edges.
5. Partition into spatial tiles (initial 128–256 m cell size), with LOD variants, bounding boxes, anchor sockets and metadata. Use stable tile IDs and deterministic output.
6. Export compressed runtime assets plus versioned manifest: origin, CRS, bounds, tile IDs, LOD sizes, hashes, URLs, collider/anchor resources, licenses, source provenance.
7. Validate malformed and missing files, overlapping seams, triangulation, coordinate reference and LOD boundaries using small fixtures.

### Runtime

Maintain tile lifecycle queued → fetching → decoding → staged → active → evicting → disposed. Prioritize near player/camera, speed/direction and current anchor tile. Start with a small configurable active collision radius and broader visual radius; calculate forward prefetch from maximum speed × load-time p95 plus safety margin. Bound queues and memory. Avoid activating a walkable render region before collision is ready. For unavailable tiles, use visible boundaries and safe slowdown/recovery rather than invisible holes. Pin occupied, near-term path and tethered tiles. Use hysteresis between load/unload thresholds and LOD switches.

For city-scale precision, use origin rebasing or local tile coordinates when required: shift physics, anchors, camera, previous transforms and spatial indexes atomically at fixed-step boundaries. Never rebase just mesh positions. Test long-distance and repeated crossings. Keep map HUD coordinates converted back to geographic reference only as needed.

### Environment art direction

Realistic but original: physically based facade materials, repeated window modules with variation, proper scale, sidewalks, crosswalks, streetlights, parks and rooftops; weather/time-of-day optionally after stable baseline. Use instanced props and independently sourced textures. Prioritize visual fidelity in near field, recognizable skyline at distance and stable motion over ultra-dense decorative geometry. Avoid implying all NYC data is complete if not validated. Add districts incrementally; keep data coverage visible in developer tools.

## 12. Rendering and asset optimization

- Start with PBR materials and measured ambient/environment lighting plus one main directional light. Use baked AO or restrained screen-space effects only when performant.
- Use sRGB color assets appropriately and linear non-color maps; verify exposure, tone mapping and shadow bias.
- Group instances by tile/material/LOD. Frustum cull; spatially partition large meshes instead of one NYC-sized draw. Simplify distant silhouettes; fade/pop transition only if budget allows.
- Limit shadow casters and shadow distance; dynamic hero shadows near camera, baked or cheaper distant detail. Prefer one measured postprocess chain, optional bloom and anti-alias settings.
- Compress textures, size by screen importance, atlas/reuse materials; use asynchronous, bounded decoding and progressive loading.
- Presets: Low (reduced resolution/shadows/effects), Medium (balanced), High (1080p target), Custom. Optional dynamic resolution with smoothing and hysteresis; respect user pixel ratio ceiling.
- Track FPS, CPU simulation time, draw calls, triangles, resident tiles, pending requests, texture/geometry counts and memory where APIs support it. GPU timings are optional and may be unavailable; never fake them.
- Context loss: pause, display recovery, recreate resources or offer reload. Dispose only after references are released.

## 13. HUD, menus, accessibility and audio

Keep the HUD minimal: current health/resource if combat active, contextual objective, small grapple validity reticle, optional minimap/speed via settings. Show controls on first tutorial and in pause menu; never hide essential prompts. Original clean visual identity; avoid cloning any established superhero game's HUD.

Menu: Continue, New Training, Controls, Graphics, Audio, Accessibility, Quit to title. Persist safe preferences with a versioned schema and defaults. Store checkpoint progress locally; invalid save falls back gracefully. Keep photo mode distinct from gameplay. Provide remapping, hold/toggle options, subtitles, contrast, independent volume, sensitivity, reduced motion and ability to pause. Mobile users receive a usable menu and clear desktop control guidance; touch controls are a separately tested feature.

Audio: original or licensed spatial city ambience, wind speed layers, line tension/attach/release cues, footsteps and combat effects; low-pass/volume transitions by context. Cap simultaneous voices, unlock audio after gesture, pause correctly. Do not copy soundtrack or recognizable sound effects.

## 14. Training and missions

Create a short original training route in a small city district: movement → jump → anchor selection → swing/release → zip/perch → wall traversal → optional combat drill. Give contextual feedback, forgiving reset and no irreversible failure. Then implement data-driven time trials, rooftop checkpoints, rescue/support scenarios with original fictional actors and objectives. Keep mission logic separate from runtime. Spawn only in loaded regions, checkpoint at safe validated positions, recover if objective assets fail. Replay routes for testing and player improvement.

## 15. Tests and milestone checklist

Automate deterministic fixtures for action edges (including blur), state guards, rope length/velocity, anchor scoring, wall projection, CCD, zip landing, hit windows, geo transform round trips, tile lifecycle and resource disposal. Browser tests cover initial load, start/pause/resume, focus, remap, low graphics, unsupported renderer fallback, saved preferences and checkpoint. Use scripted replay with seed, fixed-tick actions and checkpoint state. Compare p95 frame time and resource counts under the same build/hardware, rather than unqualified FPS claims.

Manual regression routine:
- [ ] Launch production build; menus and loading are usable.
- [ ] Ground movement, jump, slide, landing, obstacle collision and camera respond correctly.
- [ ] Swing across multiple blocks; invalid anchors fail predictably; release carries momentum.
- [ ] Zip, perch, wall run/climb, ledge and transition to free fall work without teleporting.
- [ ] Combat attack/dodge/capture loops are readable and preserve traversal invariants (if implemented).
- [ ] High-speed tile crossing causes no fall-through; repeat backtracking and origin shifts.
- [ ] Pause, tab switch, pointer unlock, resume, recovery and route disposal are stable.
- [ ] Test 30/60/120 FPS and throttled frames; compare fixed-tick behavior.
- [ ] Run 20-minute replay with performance recording; check resource growth and long stalls.
- [ ] All source assets and data have recorded license/attribution.
- [ ] Report actual pass/fail and gaps. Do not mark unchecked boxes complete.

## 16. Execution protocol for each feature

Inspect existing systems → define player-visible outcome and invariants → choose minimal implementation → add tests/fixtures → implement gameplay → connect visuals/audio/UI → playtest at multiple speeds and frame rates → profile and tune → run CI gates → update docs and report remaining limitations.

First milestone: a block-scale playground with movement, camera, attach, swing, release and safe recovery. Do not begin city-wide asset generation or advanced effects until this loop feels reliable.
