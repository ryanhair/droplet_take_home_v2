# Build Plan — TypeScript migration + component architecture

Authoritative spec for migrating the traffic-intersection sim from the current
plain-JS files (`intersection.js`, `cars.js`, `traffic_controller.js`) to a
TypeScript, component-based architecture run via Bun (no build step).

Read alongside `CONTEXT.md` (glossary) and `docs/adr/0001-controller-owns-signal-policy.md`.
The existing `intersection.js` and `cars.js` are the **reference implementation**
for all geometry, camera math, and rendering — port them faithfully (they're
verified working); don't redesign the visuals. Delete them once ported.

## Goals

1. Every component follows a common game-loop contract (`update` + `render`).
2. Components are consistent in API and design.
3. Run with `bun intersection.html` — Bun transpiles TS on the fly, no build step.

## Architecture

- **`Component`** interface: `{ update(dt: number): void; render(ctx: CanvasRenderingContext2D): void }`.
- **Two-pass game loop**: each frame, the `Simulation` calls `update(dt)` on all
  components, then `render(ctx)` on all components — in fixed order
  **Roads → Cars → Signals** (component order = draw/layer order; signals are
  overhead so they draw last).
- **`Scene`** is an injected, **pure** service (geometry + camera/projection; no
  DOM, no canvas) so components are mockable. It is an interface (in `types.ts`)
  implemented by `scene.ts`. `ctx` is **not** part of `Scene`; it flows only
  through `render(ctx)`.
- **`Cars`** is a single fleet component (owns the pool), not one component per car.
- **Mechanism / policy split** (ADR-0001): the sim provides mechanism; the
  external Controller owns signal-timing policy.
  - `Cars → Signals` is one-way (read-only `SignalView`) for future obedience —
    build `Signals.stateOf()` now, but **defer** the Cars wiring + braking logic.
  - **Demand** ("is a car waiting for approach+movement") is produced by Cars and
    surfaced as a public **getter**; the Controller consumes it. `Signals` never
    reads `Cars`. No component cycle, no shared mutable state.

## Module DAG (acyclic)

```
types.ts        enums + interfaces (Component, Scene, SignalView, LaneSensor,
                IntersectionApi). Imports nothing.
scene.ts        concrete Scene (implements Scene) + shared geometry constants
                (LANE, HALF, FAR, TAPER, RAMP_*, LEGS/legXY, lane offsets, camera).
                Imports types.ts.
roads.ts        class Roads implements Component.   ┐
signals.ts      class Signals implements Component. ├ each imports scene.ts + types.ts
cars.ts         class Cars implements Component.    ┘
intersection.ts ENTRY = composition root + bootstrap + facade. Imports the above;
                dynamically imports traffic_controller at the end.
traffic_controller.ts   stub (see below); imports enums from types.ts; uses
                        the typed window.intersection.
```

`intersection.html` loads **only** `<script type="module" src="./intersection.ts">`.

### `Scene` interface (in `types.ts`, implemented by `scene.ts`)

- `project(x, y, z): { x: number; y: number; depth: number }`
- `pxAt(depth): number`
- `legXY(approach: Approach, d: number, s: number): [number, number]`
- `setViewport(w: number, h: number): void` (recomputes the fit)

Pure geometry **constants** (FAR, HALF, LANE, TAPER, RAMP_N/F, lane lateral
offsets, the leg axes) are exported from `scene.ts` and imported where needed —
they don't need mocking. Components receive the `Scene` instance via constructor:
`new Roads(scene)`, `new Signals(scene)`, `new Cars(scene)`.

## Enums (replace string consts; used everywhere incl. the public boundary)

In `types.ts`, string enums:
- `Approach` — North | South | East | West (values `"north"`…)
- `SignalState` — Red | Yellow | Green | FlashingYellow
- `Movement` — Through | Left
- `TurnDirection` — Left | Right

The Controller imports these. **No runtime validation** (`assertApproach` etc. are
gone) — the type system is the guard. Car **colors** stay a data table (hex +
weight), not an enum; **lamp color** is derived from `SignalState`.

## Public API (facade on the `Simulation`, set as `window.intersection`)

`IntersectionApi` (in `types.ts`), all enum-typed:
- `setSignal(approach: Approach, movement: Movement, state: SignalState): void`
- `setTurnChance(approach: Approach, direction: TurnDirection, chance: number): void`
- `demand(approach: Approach, movement: Movement): boolean`  ← getter for the Controller

The facade delegates to components: `setSignal` → `Signals.set(...)`,
`setTurnChance` → `Cars.setTurnChance(...)`, `demand` → `Cars.demand(...)`.
Declare `window.intersection` typed via `declare global { interface Window { intersection: IntersectionApi } }`.

## Components — responsibilities

- **Roads**: owns `LEGS`/`legXY` use, `MARKINGS`, `PAVE`, `ARROWS`, `LEADIN`.
  `update` is a no-op (static). `render` draws grass + intersection box + per-leg
  pavement + lane markings + arrows. Port `drawGround`/`drawMarkings`/`arrow`/`legLine`.
- **Signals**: owns the per-approach state `{ [approach]: { through, left } }`
  (default: N/S through green, E/W red; all left red). `update(dt)` advances a
  blink phase (accumulate dt; `blinkOn = (phase % 1) < 0.5`). `render` draws
  mast-arm posts/arms/heads + the always-on indicator dots (port `drawSignal`,
  `drawLamp`, `drawArrowGlyph`, depth-sort far→near). Exposes `set(approach,
  movement, state)` and `stateOf(approach, movement): SignalState` (the `SignalView`).
- **Cars**: see ownership split below.

## Ownership split (who builds what)

**Agent builds everything EXCEPT the two user-owned pieces.**

- **Cars — AGENT builds:** the `Car` type, the pool (`acquire`/`release` + array),
  the color table + picker, `Cars.render(ctx)` (port `drawCars`: project a
  rectangle oriented by heading, fill color), and the `Cars` class skeleton
  (constructor(scene), `implements Component`).
- **Cars — USER builds (agent stubs):**
  - `Cars.update(dt)` — spawning, advancing, lane changes, turns, retiring.
    Stub it to spawn a **few stationary cars** at known lane positions (so
    `render` is visibly exercised) with a `// TODO(you): movement` marker.
  - `Cars.demand(approach, movement): boolean` — stub returning `false`.
- **`traffic_controller.ts` — AGENT stubs, USER writes the policy:** a starting
  file that imports the enums and uses the typed `window.intersection`, with a
  `// TODO(you): signal-timing policy` and a one-line example call. The real
  timing logic is the user's.

### Car render contract (the seam between agent `render` and user `update`)

`render` depends on exactly these `Car` fields; `update` must populate them:
`active: boolean`, `x: number`, `y: number`, `heading: [number, number]`
(unit vector), `color: string`. (`z` is a render constant, not per-car.) The
`Car` type lives in `cars.ts`; the user may add movement fields freely.

## Mechanical setup

- **`package.json`**: minimal, with `"scripts": { "start": "bun intersection.html" }`
  (Bun's HTML entrypoint serves + transpiles the TS module graph on the fly).
- **`tsconfig.json`**: `strict: true`, `moduleResolution: "bundler"`,
  `module: "ESNext"`, `target: "ESNext"`, `lib: ["ESNext", "DOM", "DOM.Iterable"]`,
  `types: []` (don't auto-pull node/bun types into browser code), `noEmit: true`,
  `verbatimModuleSyntax: true`. Used by the editor and `tsc --noEmit`; Bun runs
  regardless.
- **`intersection.html`**: replace the three `<script src=...js>` tags with a
  single `<script type="module" src="./intersection.ts"></script>`.

## Build order (verify in the browser at each step with the `browse` skill)

1. `types.ts` (enums + interfaces).
2. `scene.ts` (geometry constants + camera + `legXY`, implements `Scene`).
3. `roads.ts`, `signals.ts`, `cars.ts` (render + stubs).
4. `intersection.ts` (Simulation + bootstrap + facade + dynamic controller import).
5. `traffic_controller.ts` stub; `tsconfig.json`; `package.json`; update `intersection.html`.
6. Run `bun intersection.html`, verify: roads + signals (with indicator dots) +
   the stationary stub cars render; `window.intersection.setSignal(...)` works;
   `tsc --noEmit` is clean.
7. Delete `intersection.js`, `cars.js`, `traffic_controller.js`. Rewrite
   `CLAUDE.md` to describe the new TS architecture.

## Notes / gotchas

- Keep the exact geometry constants and drawing code from `intersection.js` /
  `cars.js` — the visuals are signed off; this is a structural refactor, not a
  redesign.
- The blink clock moves from `performance.now()` into `Signals.update(dt)`.
- The render order is **Roads → Cars → Signals**; cars must draw under the
  overhead signal arms.
- The `.claude/settings.json` hook that protected `traffic_controller.js` has
  been removed by the user — stubbing the controller is now allowed.
