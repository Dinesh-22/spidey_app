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
| F | Interact: open a mission briefing, hold beside a relay or a trapped worker; perch on a near ledge |
| C | Cling to a wall / let go |
| Ctrl | Crouch, slide at speed, dive in the air |
| Alt | Air brake |
| G / Z / R | Glide / trick / recover |
| LMB, X, V, T, Tab | Strike, launcher, dodge, tether capture, lock and cycle |
| B or MMB | Shoot one web, also in mid-air. Three hits bind a light enemy, six a heavy one |
| N (hold) | Slingshot: brace on two anchors from the ground or a perch, release to launch along the reticle |
| M / O / Esc / F3 | Map / photo mode / pause / performance overlay |

## Shooting a web

One press fires one web; holding the key does nothing more. The web goes to whatever the reticle marks, and the mark and the shot use the
same decision (`src/game/combat/webAim.ts`). Dead-on aim wins, near misses on an enemy are assisted, and an anchor never takes a shot aimed at an enemy.

| Mark | Meaning |
|---|---|
| Corner brackets | Enemy |
| Large diamond | Mission object |
| Small square | Anchor point |
| Dashed ring, "Too far" | Something is there, but out of range |
| Small ring on the reticle | Plain wall or road |

After a shot: closing ticks are a hit, a ring is a web on a wall, a red bar is a miss, "Too far" or "Blocked".

## City map

| Keyboard and mouse | Gamepad | Action |
|---|---|---|
| Drag, arrow keys | Right stick | Pan |
| Scroll, + and - | LT and RT | Zoom |
| Home | X | Back to the player |
| Click, or Enter with the map focused | Y | Set a waypoint |
| Delete | Y again | Clear the destination |
| Tab and Enter | D-pad and A | Choose a mission |

## Gamepad

Sticks move and look. RT swings, LT shoots a web, LB second line, RB zip, A jump, X strike, Y interact and launcher, B dodge,
d-pad up glide, down crouch and air brake, left tether, right trick, L3 sprint, R3 lock, Back map, Start pause.
Tested with a simulated device only, **not on hardware**.

Getting off the street: sprint, jump, hold RMB. A low attach adds a push-off and reels faster until the arc clears the road.
