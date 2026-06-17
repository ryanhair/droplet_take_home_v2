# CLAUDE.md

Context for working in this repo. This is a take-home challenge: model a
four-way traffic intersection (see `INTERSECTION.md` for the original prompt,
`README.md` for the challenge framing). The implementation is a `<canvas>`
simulation rendered in a slightly-oblique top-down 3D view, written in
TypeScript and run via Bun with **no build step**.

> The migration from the original plain-JS files to this component-based
> TypeScript architecture is **done**. `CONTEXT.md` is the glossary;
> `docs/adr/` holds the decisions; `PLAN.md` is the (now-completed) migration
> spec, kept for reference.

> **Ownership:** the user personally owns (and writes) two things — the
> `traffic_controller` signal-timing policy, and **car movement**
> (`Cars.update` + `Cars.demand`). Both are currently **stubs** with
> `// TODO(you)` markers. Agents may refine the stubs' interface but must not
> implement their logic. Everything else is fair game.

## Running / viewing

```
bun intersection.html       # or: bun start
```

Bun's HTML entrypoint serves the page and transpiles the TS module graph on the
fly (no bundler, no `tsc` emit, no dependencies). The animation runs on
`requestAnimationFrame`. `tsc --noEmit` (via `bunx tsc --noEmit`) type-checks
the project for the editor/CI; Bun runs regardless.

For agent verification, the `browse` gstack skill can screenshot it: start the
server, then `browse goto http://localhost:3000/`, wait a second, and
`browse screenshot <out> --selector "#stage"`. Cars move once movement lands, so
capture a short sequence to confirm motion. The `--clip x,y,w,h` form is handy
for zooming into one approach/corner or a signal's indicator dots.

## Architecture

A **Simulation** owns an ordered set of **Component**s and the game loop, and
exposes the public API. Every component signs a common contract —
`update(dt)` then `render(ctx)` — and the Simulation drives them in two passes
each frame: **update all, then render all**. Component order = draw/layer order:
**Roads → Cars → Signals** (signals are overhead, so they draw last, over the
cars).

Components draw against an injected **Scene**: a pure geometry + camera service
(no canvas, no DOM) so components are mockable. The drawing surface (`ctx`) is
**not** part of the Scene — it flows only through `render(ctx)`.

**Mechanism / policy split** (ADR-0001): the Simulation provides mechanism; the
external **Controller** (`traffic_controller.ts`) owns signal-timing policy and
drives the sim only through the public API. `Cars` produce **demand** (is a car
waiting for an approach + movement), surfaced as a public getter the Controller
reads; `Signals` never reads `Cars`. A future read-only `SignalView`
(`Signals.stateOf`) lets `Cars` obey lights — the interface exists, the Cars
wiring + braking is deferred. No component cycle, no shared mutable state.

## Module DAG (acyclic)

```
types.ts        Enums (Approach, SignalState, Movement, TurnDirection) +
                interfaces (Component, Scene, SignalView, LaneSensor,
                IntersectionApi). Imports nothing.
scene.ts        class Scene implements the Scene interface + shared geometry
                constants (LANE, HALF, FAR, TAPER, RAMP_*, lane offsets,
                LEGS axes, signal-mast heights, CAM). Imports types.ts.
roads.ts        class Roads    implements Component.  ┐
signals.ts      class Signals  implements Component.  ├ each imports scene.ts + types.ts
cars.ts         class Cars     implements Component.  ┘
intersection.ts ENTRY: Simulation (composition root + game loop + public facade)
                + DOM bootstrap. Imports the above; dynamically imports
                traffic_controller last (so the API is in place first).
traffic_controller.ts  external Controller stub; imports the enums and uses the
                       typed window.intersection.
```

`intersection.html` loads **only**
`<script type="module" src="./intersection.ts">`.

## Enums (the type system is the guard — no runtime validation)

In `types.ts`, string enums used everywhere including the public boundary:
`Approach` (north/south/east/west), `SignalState`
(red/yellow/green/flashing-yellow), `Movement` (through/left), `TurnDirection`
(left/right). The Controller imports these. Car **colors** stay a data table
(hex + weight); **lamp color** is derived from `SignalState`.

## Public API (`window.intersection`, typed `IntersectionApi`)

The facade lives on the `Simulation` and delegates to components:

```ts
intersection.setSignal(approach, movement, state); // -> Signals.set
intersection.setTurnChance(approach, direction, chance); // -> Cars.setTurnChance
intersection.demand(approach, movement): boolean; // <- Cars.demand (Controller reads)
```

All enum-typed; `window.intersection` is declared via `declare global`. There is
no on-page control panel (removed by design).

## Coordinate systems (important)

Three frames are in play; keep them straight. They live in `scene.ts`.

1. **World** — `+x` = east, `+y` = north, `z` = up; ground is `z=0`. The
   intersection is centered at the origin. Units are arbitrary "world units"
   (a lane is `LANE = 38` wide).
2. **Leg-local `(d, s)`** — road geometry and signals are authored ONCE per
   approach leg and drawn for all four via a rotation. `d` = distance from
   center along the leg (outward), `s` = lateral offset (`s≈0` = median,
   `+s` = the approach/right-hand side). `scene.legXY(approach, d, s)` →
   world `[x, y]`; `LEGS` holds the per-leg `out`/`side` axes.
3. **Screen** — `scene.project(x, y, z)` is a pinhole camera tilted `TILT = 32°`
   off straight-down. `setViewport(w, h)` recomputes the fit each resize.
   `scene.pxAt(depth)` converts world widths → screen pixels.

Naming: an **approach** is named for the leg the traffic faces. `south` approach
= the south leg = **northbound** traffic. Same convention as the API.

## Components

### Roads (`roads.ts`)
Static (`update` is a no-op). Owns the `MARKINGS` / `PAVE` / `ARROWS` / `LEADIN`
data tables, all authored in leg-local `(d, s)` and rotated per leg. `render`
draws grass + intersection box + per-leg tapered pavement + lane markings +
lane arrows. The asymmetric "pinwheel": far out each road is 5 lanes (2 through
each way + a shared center turn lane); past `TAPER` the approach side gains a
left-turn lane (center lane → double-yellow median, S-curve lead-in) and a
right-turn lane (outer edge tapers outward). The two through lanes line up
across the intersection (`±38`/`±76`).

Lane lateral positions (`s`, approach side): left-turn `0`, inner through `38`,
outer through `76`, right-turn `114`.

### Signals (`signals.ts`)
Owns per-approach state `{ through, left }` (default: N/S through green, E/W
through red, all left red). `update(dt)` advances a blink phase
(`blinkOn = (phase % 1) < 0.5`). Real mast-arm signals authored in leg-local
`(d, s, z)`: a post on the driver's left, an arched arm spanning the street, and
a head over each approach lane. Heads are **true 3-D objects facing their
approaching traffic**, so off-axis heads foreshorten and only the camera-facing
approach shows lit lamps (backface-culled by a `facing` dot product). Each head
also has a **tiny always-on indicator dot on top of the arm** so every signal's
state is readable from above regardless of facing. The left head shows arrows;
through/right heads show round lamps. `render` depth-sorts far→near. Exposes
`set(approach, movement, state)` and `stateOf(...)` (the read-only `SignalView`).

### Cars (`cars.ts`)
A single fleet component owning a reusable **pool** (`acquire`/`release`; only
allocates when all are busy). **AGENT-owned:** the `Car` type, the pool, the
weighted color table + picker, turn-chance storage + `setTurnChance`, and
`render` (projects a rectangle oriented by `heading`, filled with the car color,
lifted to `CAR_Z`). **USER-owned (currently stubbed):**
- `update(dt)` — spawning, advancing, lane changes, turns, retiring, obeying
  signals. The stub seeds a few stationary cars (one per approach, inner through
  lane) so `render` is exercised. Marked `// TODO(you): movement`.
- `demand(approach, movement)` — stub returns `false`. Marked `// TODO(you)`.

**Car render contract** (the seam): `render` depends on exactly `active`, `x`,
`y`, `heading` (unit vector), `color`. `update` must populate them; the user may
add movement fields freely. `z` is a render constant (`CAR_Z`), not per-car.

## Not done yet / next steps

- **Car movement** — `Cars.update` is a stub (stationary seed cars). The user
  writes spawning / through-lane travel / left+right turns / retirement.
- **Signal obedience + collisions** — cars don't yet read `SignalView` or brake;
  the `stateOf` interface exists, the Cars wiring is deferred.
- **`traffic_controller.ts`** — a stub. The spec's signal behavior (timer-driven
  changes, opposing left-turn phasing, vehicle sensors via `demand`, a
  pedestrian walk phase) is the user's to write; it drives the sim via the
  public API.

## Conventions

- Code is Prettier-formatted (2-space, the user runs it). Match surrounding
  style; keep the data-table + small-helper structure.
- Geometry is authored once in leg-local coords and rotated for all four legs —
  prefer adding to the `(d, s)` tables over hand-rolling per-direction world
  math.
- TypeScript is `strict` (`tsconfig.json`); the type system replaces runtime
  validation at the public boundary. `verbatimModuleSyntax` is on, so use
  `import type` for type-only imports.
- Commits: imperative subject, short body explaining the why; trailer
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`.
  Work happens on `main` (solo repo). Don't commit `.gstack/`.
- When a change is visual, verify with a `browse` screenshot before claiming
  done.
