# Progress

Updated 2026-12-24. Status words: **verified** (a test or measurement backs it), **built** (runs, not fully verified), **open**.

| Phase | Status | Evidence or gap |
|---|---|---|
| 1 Foundation | verified | lint, typecheck, build; clock tests at 30-144 FPS and irregular frames |
| 2 Character controller | verified | `controls.mjs` ground suite |
| 3 Core swinging | verified | rope, flow and street-launch tests; no human feel test yet |
| 4 Advanced traversal | verified | zip, perch, climb, wall-jump, glide, dive, brake, vault; ledges tested on real tiles |
| 5 NYC world | built, all five boroughs | 1.08 M buildings generated in the browser from 50 MB of packed data, 128 bridge decks; Manhattan is tested by play, Brooklyn and one bridge by screenshot only |
| 6 Graphics and animation | built | screenshots reviewed; not every pose or enemy animation has been inspected |
| 7 Combat and missions | verified, most travel excepted | all five levels completed by a bot with no knockdowns in levels 2 to 5; First Line played from a fresh save through reload; travel without teleporting tested to the first Dead Air roof |
| 8 UX | built | menus, save, remap verified; photo export, high contrast, pointer-lock denial and a simulated gamepad verified; no real gamepad tested |
| 9 Optimisation | verified, one target missed | 20-minute soak passes at 60 FPS; draw calls exceed 250 |
| 10 Final validation | open | |

## Defects found by testing and fixed

- Zip and perch rejected almost every real roof edge: the probe landed in the gutter behind thin parapets (3 of 772 passed at the old inset, 756 of 772 at the new one).
- Sprint, jump, swing from the street dropped the line within 0.3 s.
- Story waves could count as cleared without spawning if the site was not loaded.
- 595 cells were never baked, leaving holes including part of Central Park.
- Recovery deadlocked when the safe spot had been streamed out.
- Falling in water near a shoreline could respawn the hero in a loop: the first 20-minute soak recorded 1,430 recoveries. Safe spots now need 6 m of dry margin, and a bad one is replaced by the nearest dry ground.
- Moving vehicles had no collision, and turning ones ignored the hero.

- Lag in a normal browser window: it ran on the Intel GPU. See `performance.md`; use `npm run play`.

- First Line could not be finished by a player already standing, or clinging to a wall, when it asked them to land.
- Replaying a mission paid XP again.
- An enemy knocked off a roof left its mission waiting with nothing marked. Fallen enemies now count as captured, and distant ones are marked.
- A button still held on a gamepad dismissed the result panel as it opened.

## Next

1. Bring draw calls under 250 (skyline tiles are the likely cause).
2. Draw bridges on the city map (they exist in the world but not on the map) and put traffic on them. Subway entrances are also missing.
3. Play-test the outer boroughs; story content is all in Manhattan.
4. Test a real gamepad.
5. Human playtest of swing feel.
