# Spidey Skyrigger

A third-person superhero game that runs in the browser. You play Halyard, a former bridge rigger, swinging, running and fighting across a streamed 3D New York built from real building and street data.

![Halyard swinging up 7th Avenue](docs/images/swinging.jpg)

> **Status:** in development. Traversal, combat, a five-level campaign, optional training and three time trials are playable. See [progress](docs/PROGRESS.md) for what is verified and what is still open.

![The same street before and after the city update](docs/images/issue-2-street-day.jpg)

## Features

- **Traversal:** physics-based line swinging, zips, slingshot launches, wall-running, climbing, vaulting, perching, gliding and diving
- **Combat:** melee combos, launchers, aimed web shots, tether captures, dodges with slow motion, and a danger-sense indicator
- **Campaign:** five short, forgiving levels with briefings, checkpoints and a map that tracks where to go next
- **City:** all five boroughs streamed in three levels of detail, with traffic, pedestrians, weather and time of day
- **Options:** remappable controls, graphics presets with automatic quality scaling, high contrast, reduced motion and captions

## Requirements

- Node.js 22
- A browser with WebGL 2. Development and testing use Chrome on Linux
- A dedicated graphics card is strongly recommended

## Getting started

### 1. Install

```bash
git clone https://github.com/Dinesh-22/spidey_app.git
cd spidey_app
npm ci
```

### 2. Play

```bash
npm run play
```

The city data is included (`public/city`, about 50 MB). You only need [world data](docs/world-data.md) if you want to rebuild it from source.

This builds the game if it is not already being served, serves it at <http://localhost:3111>, and opens it in its own Chrome window.

**Laptops with two GPUs:** on Linux, a normal browser window may use the slower integrated GPU. `npm run play` selects the NVIDIA GPU when its driver is installed. See [performance](docs/performance.md).

## Controls

| Key | Action |
|---|---|
| W A S D, mouse | Move, look |
| Space | Jump (hold to charge), release a swing |
| Shift | Sprint, boost a swing |
| Right mouse / Q (hold) | Swing line / second line |
| E / N (hold) | Zip / slingshot |
| C / F / G | Cling to a wall / perch / glide |
| Left mouse / X / V | Strike / launcher / dodge |
| B / T / Tab | Shoot a web / tether / lock on |
| M / Esc | Map / pause |

Every action can be remapped under **Settings > Controls**. The [full list](docs/controls.md) has the rest.

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run lint`, `npm run typecheck` | Static checks |
| `npm test` | Unit and simulation tests |
| `npm run preview` | Production build served on port 3111 |
| `npm run test:e2e` | Browser tests; needs `npm run preview` |
| `npm run test:perf` | Scripted performance run; same requirement |
| `npm run city:pack` | Rebuild `public/city` from the raw map data |

CI runs lint, typecheck, unit tests and a production build.

### Deployment

The game is live at <https://spidey-skyrigger.vercel.app>. Merging to `main` deploys it automatically, and pull requests get a preview. [Deployment](docs/deployment.md) covers the setup, deploying by hand and rollback.

### Project layout

```text
app/                Next.js route shell
src/game/           Game runtime: simulation, world streaming, rendering, audio (no React)
src/ui/             React menus, HUD and settings
src/shared/         Settings shared by both
tests/              Unit tests, and browser tests in tests/e2e
tools/              Launcher, benchmarks and the city data packer
docs/               Architecture, tuning, testing and decision records
```

Built with Next.js, React, TypeScript, Three.js and Rapier. Start with the [architecture guide](docs/architecture.md); [testing](docs/testing.md) and [tuning](docs/tuning.md) go deeper.

## Contributing

1. Create a branch from `main`.
2. Keep each change focused, and add tests for behaviour you change.
3. Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`.
4. Open a pull request that says what changed and how you tested it.

Do not commit raw map data, or art and audio you do not have the right to use.

## Credits and data

- Buildings: NYC 3D Building Model, NYC DoITT, via NYC Open Data
- Streets, parks, water and trees: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License

The hero, story, enemies, signs, sound and music are original to this project. It is not affiliated with or endorsed by Marvel or any other rights holder.

## License

No license has been chosen yet, so all rights are reserved by default.
