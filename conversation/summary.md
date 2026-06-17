# How we built the traffic-intersection sim

A two-session build of a `<canvas>` four-way intersection rendered in an oblique
(~32°) top-down 3D view. The work split cleanly into a
**prototype-and-architecture** session and a **car-movement-and-controller**
session.

## The arc of the build (how)

### Session 1 — prototype → architecture (`initial_prototype_and_plan.txt`)

1. **Single-file HTML prototype.** Started as one `intersection.html`: pinhole-camera
   projection, a 4-way intersection, and a `window.intersection` signal API with an
   on-page control panel.
2. **Iterated the geometry conversationally.** Lane arrows shrunk to fit lanes; then a
   full redesign to the asymmetric "pinwheel" — a 5-lane cross-section (2 through +
   shared center turn lane) where, past a halfway taper, the approach side gains a
   left-turn lane (with a yellow S-curve "lead-in") and a right-turn lane. This was a
   tight clarify-then-build loop — the interpretation was corrected more than once
   (e.g. "it's not a nose… it's an S-curve," "it should be yellow").
3. **Realistic signals.** Replaced billboard lamps with true 3D mast-arm signals (post
   + arched arm + per-lane heads facing approaching traffic), plus an always-on
   indicator dot per head so off-axis signals stay readable from above.
4. **Cars.** Pooled, weighted-color rectangles traveling the through lanes, then left
   turns (merge → 90° CCW arc), then right turns (tight CW arc) — all authored once in
   leg-local coords.
5. **Architecture pivot.** Decided to move to TypeScript-run-via-Bun (no build step),
   and rather than a mechanical port, we **redesigned from the ground up** using
   `/grill-with-docs`: a `Component {update, render}` contract, an injected pure
   `Scene`, a `Roads → Cars → Signals` two-pass loop, and the key decision (ADR-0001)
   that **signal-timing policy lives in an external Controller, not in `Signals`** —
   which dissolved the apparent Cars↔Signals cycle (cars read a read-only `SignalView`;
   cars expose `demand`; the Controller closes the loop). Captured in `CONTEXT.md`,
   `PLAN.md`, and `docs/adr/0001`, then committed before clearing context.

### Session 2 — implementation (`car_movement_and_intersection_controller.txt`)

6. **Executed the migration** to 7 TS modules per `PLAN.md` (types → scene →
   roads/signals/cars → intersection + controller stub), typechecked and
   screenshot-verified.
7. **Built car movement** (after a stint of self-authored movement — see below):
   spawning, per-approach spawn rates, signal obedience, car-following, and the full
   turn system.
8. **Controller iterations** (owner-written): fixed-timer → behavior-tree with
   protected left phases → tuning.

### Session 3 — review, controls, signal cleanup, and tooling (this session)

9. **Code review.** A five-axis review (correctness / readability / architecture /
   security / performance) over the finished `cars.ts` and the controller —
   surfaced approach-phase overlap gaps, a controller timing off-by-one, and dead
   code.
10. **Control panel.** Added a right-side on/off toggle wired to the controller's
    `enable()`/`disable()`.
11. **Signal-state cleanup.** Removed flashing-yellow from `Signals` (and the
    enum) and added an `Off` state that renders dark — so blinking becomes the
    Controller's job (it toggles Yellow ↔ Off itself rather than the signal
    owning a blink clock).
12. **Controller completion** (owner-written). Refactored to
    `buildTrafficController(api)` with the API injected (dropping the
    `window.intersection` global), and `enable()`/`disable()` driving the
    Yellow ↔ Off blink.
13. **Dropped Bun for esbuild + npm.** A single `npm start` builds and serves;
    `npm run build` chains `tsc` then bundles to `dist/`. No runtime dependency on
    Bun.
14. **Doc refresh.** Brought `CLAUDE.md` current, rewrote the `README` as the
    submission write-up, and renumbered the transcripts.

## What Claude built

- The entire visual/geometry layer: projection/camera, the pinwheel road geometry and
  lane markings, the 3D mast-arm signals + indicator dots.
- The initial car system (pool, weighted colors, straight travel, left/right turn arcs)
  in the prototype.
- The architecture design itself (driven by the owner's decisions through the
  grilling), and the full TypeScript migration — all components, the
  `Simulation`/facade/bootstrap, enums, and the ownership stubs.
- **The final, complete `cars.ts`** — turns, lane-change merging, signal obedience
  (protected lefts, no right-on-red, commit-once-in-box), kinematic braking, queue
  separation, and the real `demand()` sensor. This was explicitly handed back
  mid-session: *"At this point, I'll have you write it."*
- Supporting work: docs (`CLAUDE.md`, `CONTEXT.md`, `PLAN.md`, ADR), the
  `traffic_controller.js`-protection hook (later lifted), and the careful two-commit
  git surgery to separate in-progress owner work from the migration.

## What the owner (Ryan) built

The two pieces reserved as personally-owned (encoded into the plan: *"the portions
that I'll build, myself"*):

- **`traffic_controller.ts`** — the signal-timing policy, owner-written across every
  iteration: the first fixed-timer state machine, then the rewrite into a behavior-tree
  (Sequence/Selector) driver with **protected left-turn phases** (NS-left → NS →
  EW-left → EW), and the timing tuning. Claude only drafted commit messages and flagged
  issues (a stray `console.log`, dead code) — never wrote its logic.
- **Car movement — the first cut.** Before delegating it, the owner personally wrote
  the early `Cars.update`: per-approach spawn rates (to enable asymmetric demand), the
  accel/decel model (`desiredSpeed`/`currentSpeed`), real-`dt` integration, and the
  first `shouldStop`/`shouldSlow` signal-and-following logic. Claude acted as a reviewer
  here — diagnosing the "cars too slow" bug (`speed 60` + hardcoded `0.016`) and the
  `Math.abs`/queue-index bugs in the stop logic with suggestions only. The owner later
  asked Claude to take over and finish it.

A nice tell in the history: commits with no AI co-author trailer (`599a0ab`,
`c3d3168`, `42dcf27`, `615b625`, etc.) were deliberately attributed to the owner —
including the final `cars.ts`, which Claude wrote but the owner committed as their own
since it's their file to own.
