# Controls

Every action is remappable under Settings > Controls. Assigning a key that is already in use swaps the two.
Defaults live in `src/game/input/actions.ts`; each default below is exercised with real key events by
`tests/e2e/controls.mjs`, except where noted.

| Default | Action |
|---|---|
| W A S D / arrows | Move; steer in the air and on walls |
| Mouse | Look and aim |
| Space (hold) | Jump (charged jump); wall kick; release a swing with a jump |
| Shift | Sprint; boost while swinging |
| RMB (hold) | Swing line. Can be a toggle (Accessibility) |
| Q (hold) | Second line; transfers without losing speed |
| E | Zip to the reticle point or ledge |
| F | Interact; perch on a near ledge |
| C | Cling to a wall / let go |
| Ctrl | Crouch, slide at speed, dive in the air |
| Alt | Air brake |
| G / Z / R | Glide / trick / recover |
| LMB, X, V, T, Tab | Strike, launcher, dodge, tether capture, lock and cycle |
| B or MMB | Line shot, also in mid-air. Three hits bind a light enemy, six a heavy one |
| N (hold) | Slingshot: brace on two anchors from the ground or a perch, release to launch along the reticle |
| M / O / Esc / F3 | Map / photo mode / pause / performance overlay |

Gamepad input is implemented but has **not been tested on hardware**.

Getting off the street: sprint, jump, hold RMB. A low attach adds a push-off and reels faster until the arc clears the road.
