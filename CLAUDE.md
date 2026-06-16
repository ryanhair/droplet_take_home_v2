# CLAUDE.md

Context for working in this repo. This is a take-home challenge: model a
four-way traffic intersection (see `INTERSECTION.md` for the original prompt,
`README.md` for the challenge framing). The implementation is a `<canvas>`
simulation rendered in a slightly-oblique top-down 3D view.

> **ACTIVE WORK — read `PLAN.md` first.** We are mid-migration from plain JS
> (`intersection.js`, `cars.js`, `traffic_controller.js`) to a TypeScript,
> component-based architecture run via Bun. `PLAN.md` is the authoritative build
> spec; `CONTEXT.md` is the glossary; `docs/adr/` holds the decisions. The
> sections below describe the **current (pre-migration) JS code**, which is the
> reference implementation for the geometry/rendering being ported. Once the
> migration lands, this file gets rewritten to describe the TS architecture.

> **Ownership:** the user personally owns (and writes) two things — the
> `traffic_controller` signal-timing policy, and **car movement** (`Cars.update`
> + `Cars.demand`). Agents may *stub* both (an interface + a `// TODO(you)`
> marker) but must not implement their logic. Everything else is fair game. (An
> earlier hard rule blocking `traffic_controller.js` has been lifted.)

## Files

- `intersection.html` — shell page. Loads, in order, `intersection.js`,
  `cars.js`, then `traffic_controller.js`. No inline logic.
- `intersection.js` — the world: geometry, camera/projection, road + signal
  rendering, the game loop, and the public API (`window.intersection`).
- `cars.js` — the vehicle simulation (pool, spawning, lane changes, turns,
  rendering). Loaded **after** `intersection.js` because it uses its globals
  (`FAR`, `project`, `ctx`); the render loop calls `updateCars`/`drawCars` and
  the API mutates `leftTurnChance`/`rightTurnChance`. These files share global
  scope (plain `<script>`s, no modules), so load order matters.
- `traffic_controller.js` — the external signal controller. The user owns its
  **policy logic** (see the Ownership note above); agents may stub the interface
  but not implement it. Drives the sim only through `window.intersection`.
- `.gstack/` — local tooling state, git-ignored.

## Running / viewing

Open `intersection.html` directly in a browser (`file://` works, no build step,
no server, no dependencies). The animation runs on `requestAnimationFrame`.

For agent verification, the `browse` gstack skill can screenshot it:
`browse goto file://<abs>/intersection.html`, wait a second, then
`browse screenshot <out> --selector "#stage"`. Cars move, so capture a short
sequence (e.g. 4 frames ~0.4s apart) to confirm motion. The `--clip x,y,w,h`
form is handy for zooming into one approach/corner.

## Coordinate systems (important)

Three frames are in play; keep them straight:

1. **World** — `+x` = east, `+y` = north, `z` = up; ground is `z=0`. The
   intersection is centered at the origin. Units are arbitrary "world units"
   (a lane is `LANE = 38` wide).
2. **Leg-local `(d, s)`** — road geometry and signals are authored ONCE per
   approach leg and drawn for all four via a rotation. `d` = distance from
   center along the leg (outward), `s` = lateral offset (`s≈0` is the median,
   `+s` = the approach/right-hand side). `legXY(leg, d, s)` → world `[x, y]`.
   The four legs are `LEGS = {south, north, east, west}` with `out`/`side` axes.
3. **Screen** — `project(x, y, z)` is a pinhole camera tilted `TILT = 32°` off
   straight-down (mostly looking down). `computeFit()` auto-scales/centers the
   scene each resize. `pxAt(depth)` converts world widths → screen pixels.

Naming: an **approach** is named for the leg the traffic faces, matching the
signal API. `south` approach = the south leg = **northbound** traffic. This is
the same convention used by `setSignal` and the turn-chance setters.

## Road geometry (the asymmetric "pinwheel")

Far from the intersection each road is **5 lanes**: 2 through each way + a
**shared center turn lane** (solid-yellow outer / dashed-yellow inner, the
classic two-way-left-turn lane). Near the intersection (past `TAPER = 336`,
~halfway out) the _approach side only_ gains turn lanes:

- The center lane ends → double-yellow median. A **left-turn lane** opens at
  the center; the inner through lane connects to it via a yellow S-curve
  lead-in. (A car merging in slides over to lateral `0`.)
- The outer edge **tapers outward** to add a **right-turn lane**.
- The departing side stays plain (2 lanes). So each arm is lopsided, but the
  four approaches are rotationally symmetric — a pinwheel. The crossing box is
  `HALF = 133` half-width.

Lane lateral positions (`s`, approach side), per approach:

| lane            | `s` | world x/y on each leg |
| --------------- | --- | --------------------- |
| left-turn       | 0   | the median/centerline |
| inner through   | 38  | ±38                   |
| outer through   | 76  | ±76                   |
| right-turn lane | 114 | ±114                  |

The two **through lanes line up across the intersection** (world `x=±38/±76`,
`y=±38/±76`), which is why straight-through cars are simple world-space lines.

`MARKINGS` is a data table of polylines authored in `(d, s)` and drawn per leg
by `legLine`. `PAVE` is the pavement outline (incl. the right-turn bulge).

## Signals

Real mast-arm signals, authored in leg-local `(d, s, z)`:

- A **post** on the driver's left, an **arched arm** spanning the street, and a
  **head over each approach lane** (`HEADS` at `s = 0/38/76/114`).
- Heads are **true 3-D objects facing their approaching traffic**, so off-axis
  heads foreshorten to slivers — only the camera-facing approach shows lit
  lamps. Lamp visibility is backface-culled by the `facing` dot product.
- Because of that, each head also has a **tiny state-indicator dot on top of
  the arm**, drawn unconditionally so every signal's state is readable from
  above regardless of facing.
- The left lane head shows arrows; through/right heads show round lamps.
- States: `red`, `yellow`, `green`, `flashing-yellow` (the dot + lamp blink in
  sync via `blinkOn`). State lives in `signals[approach] = {through, left}`.

## Vehicles

A pooled, reusable car system updated by the game loop (delta-time based):

- **Pool** (`carPool` / `acquireCar`): reuses retired (inactive) cars and only
  allocates when all are busy. Cars retire when they pass the far edge.
- **Colors** weighted by occurrence (`pickColor`): white 35, silver 15,
  black 15, red/green/blue 10 each, yellow 5. Cars are small rectangles
  (`CAR_LEN×CAR_WID`), lifted to `CAR_Z`, drawn oriented along real motion
  (heading derived from frame-to-frame delta, so they angle through merges/turns).
- **Spawning**: 8 `STREAMS` (4 approaches × 2 through lanes) spawn at the far
  end on randomized intervals at `CAR_SPEED` (140 u/s).
- **Turns** (3-phase path: approach/merge → arc → exit):
  - Inner-lane cars may **turn left** (prob `leftTurnChance[approach]`): merge
    to lateral `0`, then a wide CCW 90° arc (`R=100`) onto the inner lane of the
    cross street.
  - Outer-lane cars may **turn right** (prob `rightTurnChance[approach]`): merge
    to the right-turn lane (`±114`), then a tight CW 90° arc (`R=40`) onto the
    outer lane of the cross street.
  - One quarter-circle config per approach per direction in `LEFT_TURNS` /
    `RIGHT_TURNS` (rotations of the same arc). `laneChangeLat(d, from, to)`
    smoothsteps the merge; the arc phase reads center/radius/signed-angular-
    speed/start-distance from the config (sign-aware so CW and CCW both work).

## Public API (`window.intersection`)

The sim exposes only what an external controller needs; it does NOT include an
on-page control panel (removed by design).

```js
intersection.setSignal(approach, group, state); // group: 'through' | 'left'
intersection.setLeftTurnChance(approach, chance); // [0, 1], default 0.20
intersection.setRightTurnChance(approach, chance); // [0, 1], default 0.20
```

`approach` ∈ `north | south | east | west`;
`state` ∈ `red | yellow | green | flashing-yellow`. All validate input and
throw on bad values (`assertApproach` / `assertState` / `assertChance`).

## Not done yet / next steps

The sim is the "world"; the controller is separate. Currently:

- **No collisions and no signal obedience** — cars drive through on red and
  overlap freely. (Stopping at lights / following distance is the likely next
  step, and the reason the indicator dots exist.)
- `traffic_controller.js` is empty — the spec's signal behavior (timer-driven
  changes, opposing left-turn phasing, vehicle sensors, a pedestrian walk
  phase) is the user's to write (policy ownership; agents stub only). It drives
  the sim via the public API.

## Conventions

- Code is Prettier-formatted (2-space, the user runs it). Match surrounding
  style; keep the data-table + small-helper structure.
- Geometry is authored once in leg-local coords and rotated for all four legs —
  prefer adding to the `(d, s)` tables over hand-rolling per-direction world math.
- Commits: imperative subject, short body explaining the why; trailer
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`.
  Work happens on `main` (solo repo). Don't commit `.gstack/`.
- When a change is visual, verify with a `browse` screenshot before claiming done.

```

```
