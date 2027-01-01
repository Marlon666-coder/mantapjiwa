# PROJECT STADIUM

A 3D football (soccer) game that runs entirely in the browser — no backend, no
paid services, no external API keys. Built with **Vite + TypeScript + Three.js**
and the **Rapier** physics engine, deployable to **GitHub Pages** as a static site.

Play on desktop (keyboard/gamepad) or mobile (on-screen joystick + action buttons),
in Chrome, Edge, Safari or Firefox.

> All clubs, players, crests, kits and sponsors are **original and fictional**.
> No real, licensed names, logos or likenesses are used.

## Features

- **Playable 11 v 11 matches** with a fixed-step physics simulation: kickoff,
  passing, shooting, dribbling, tackling, headers, set pieces (throw-ins, corners,
  goal kicks, free kicks, penalties), offside, fouls, yellow/red cards, injuries,
  substitutions, added time, half-time, full-time and penalty shoot-outs.
- **Realistic ball physics** — gravity, drag, Magnus curve, rolling resistance,
  bounce, and collisions with posts, crossbar, net and boards (Rapier + a custom
  aerodynamic model). Shots, finesse curlers, chips, lobbed balls and crosses are
  solved to hit their targets.
- **Structured AI** with a tactical team layer (formation anchors, pressing,
  marking, offside line, off-the-ball runs) and a per-player decision model using
  expected-threat / expected-goals valuation. Five difficulties: Beginner,
  Amateur, Professional, World Class, Legendary. Dedicated goalkeeper AI
  (positioning, diving saves, claims, distribution, 1-v-1s).
- **Procedural 3D players** — fully rigged, skinned humanoid meshes (head, hair,
  face, kit, shorts, socks, boots, shirt numbers & names) animated with a
  procedural animation system (idle, walk/run/sprint, dribble, pass, shot, finesse,
  header, slide/standing tackle, skills, celebrations, keeper dives, and more) with
  smooth transitions.
- **Detailed stadiums** — tiered stands, instanced GPU crowd that reacts to the
  game, animated LED advertising boards, floodlights, nets that ripple, dugouts,
  tunnel, corner flags, TV cameras, dynamic sky (day/sunset/night) and a skyline.
- **Broadcast presentation** — multiple cameras (TV/broadcast, dynamic, close-up,
  set-piece, celebration, cinematic replays), goal replays, HUD scoreboard, radar,
  possession bar, toasts and commentary.
- **Game modes** — Quick Match, Tournament (knockout / groups+KO / league),
  Career (season-long league with table, fixtures, budget, objective and golden
  boot), Training drills, Team Management (formation, lineup, captain, tactics,
  kits), Stadium viewer, Statistics, Profile and Settings.
- **Mobile-first controls** — floating virtual joystick, context-sensitive action
  buttons (attack/defend), multi-touch, adjustable layout/size/opacity, safe-area
  handling and a rotate-to-landscape prompt.
- **Performance** — Low / Medium / High presets plus **Auto** quality that adapts
  to the measured frame rate; instancing, LOD animation, frustum culling, object
  pooling and texture atlases.
- **Persistence** — settings, team edits, profile, statistics, match history and
  tournament/career progress saved to `localStorage`, with validation so corrupt
  data never breaks the game.
- **Synthesized audio** — crowd ambience, whistles, kicks, saves, goal roars and
  menu music generated with the Web Audio API (no audio files to ship). Audio
  starts after the first user interaction, per browser policy.

## Tech stack

| Area          | Choice                                              |
| ------------- | --------------------------------------------------- |
| Build         | Vite 8 + TypeScript                                 |
| Rendering     | Three.js (WebGL2)                                   |
| Physics       | `@dimforge/rapier3d-compat` (WASM, inlined)         |
| UI / menus    | React 19                                            |
| Fonts/icons   | Fontsource (self-hosted), lucide-react              |
| Storage       | localStorage                                        |
| Hosting       | GitHub Pages (static) via GitHub Actions            |

## Run locally

Requires Node.js **20.19+** (or 22+).

```bash
npm install     # install dependencies
npm run dev     # start the dev server (http://localhost:5173)
npm run build   # type-check + production build into dist/
npm run preview # serve the production build locally
npm test        # headless gameplay + render unit tests (Vitest)
```

## Controls

### Keyboard (desktop)

| Key              | Action                         |
| ---------------- | ------------------------------ |
| `W A S D` / arrows | Move                         |
| `Shift`          | Sprint                         |
| `J` / `Space`    | Shoot                          |
| `K`              | Pass · Tackle (on defence)     |
| `L`              | Through ball · call press      |
| `I`              | Lob / Cross                    |
| `U`              | Sliding tackle                 |
| `O`              | Skill move                     |
| `Tab` / `Q`      | Switch player                  |
| `E` / `Ctrl`     | Finesse shot · Contain         |
| `Esc` / `P`      | Pause                          |

Standard gamepads are detected automatically.

### Touch (mobile)

Left: floating 360° virtual joystick. Right: action buttons that switch between
attacking (Shoot / Pass / Through / Lob / Skill) and defending (Tackle / Slide /
Switch / Skill). Size, position, opacity and sensitivity are configurable in
**Settings**. Play in landscape.

## Deploy to GitHub Pages

This repo ships a workflow at `.github/workflows/deploy.yml` that builds the site
and publishes it to GitHub Pages on every push to `main`.

1. Push this repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or run the workflow manually). The action installs
   dependencies, runs tests, builds with the correct base path
   (`/<repository-name>/`) and deploys.
4. The site will be available at `https://<user>.github.io/<repository-name>/`.

The Vite `base` path is taken from the `BASE_PATH` environment variable set by the
workflow, so asset URLs resolve correctly from the repository sub-folder. Locally
it falls back to a relative base, which also works from any sub-directory.

## Project structure

```
project-stadium/
├─ public/                 # static assets (icons, manifest, .nojekyll)
├─ src/
│  ├─ core/                # math, events/stores, RNG
│  ├─ data/                # teams, players, formations, kits, crests, stadiums
│  ├─ physics/             # Rapier world, ball aerodynamics & trajectory predictor
│  ├─ sim/                 # MatchEngine, Ball, Player, Team, rules, set pieces, shoot-out
│  ├─ ai/                  # team tactics, player FSM, goalkeeper AI, evaluation
│  ├─ render/              # MatchView, player models & animation, particles, HUD state
│  │  └─ player/           # procedural skinned mesh, skeleton, kit textures, animator
│  ├─ stadium/             # pitch, goals, stands, crowd, boards, lights, environment
│  ├─ camera/              # CameraDirector (broadcast/dynamic/cinematic)
│  ├─ controls/            # keyboard/gamepad, touch, human controller
│  ├─ systems/             # audio, save/load, quality presets
│  ├─ modes/               # tournament & career
│  ├─ ui/                  # React screens (menu, match HUD, management, etc.)
│  ├─ app/                 # top-level app store
│  └─ main.tsx             # entry point
├─ tests/                  # Vitest (headless simulation, kicks, render construction)
├─ .github/workflows/      # GitHub Pages deployment
├─ index.html
└─ vite.config.ts
```

## Testing

`npm test` runs Vitest headlessly:

- **`sim.test.ts`** — plays full AI-vs-AI matches end to end, asserting the game
  flows through both halves to full time, produces goals/shots/passes, keeps the
  ball live, and resolves knockout draws via a shoot-out — with no `NaN` states.
- **`kicks.test.ts`** — fires the real Rapier ball and checks shots, finesse
  curlers, ground passes and lofted passes arrive on target.
- **`render.test.ts`** — builds every procedural player mesh (all detail levels &
  hair styles), kit textures, crests and every animation clip, asserting finite
  vertices and normalized skin weights.

## Known limitations / roadmap

- **Online multiplayer** is intentionally not implemented — GitHub Pages is static
  hosting with no real-time backend. The code keeps gameplay decoupled from input
  sources so a networking layer can be added later; there are **no fake online
  buttons**.
- Training drills currently use the full match engine on a quiet practice ground;
  dedicated scripted objectives/scoring are a planned enhancement.
- Transfers in Career are represented by budget/objective progression; a full
  transfer market UI is future work.
- Player/club editing is limited to formation, lineup, captain, tactics and kit
  choice.

## License

Source code is provided for this project. All visual identities (club names,
crests, kits, player names) are fictional and original to this project.
