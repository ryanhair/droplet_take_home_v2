// ---------------------------------------------------------------------------
// types.ts — enums + interfaces shared across the simulation. Imports nothing.
// ---------------------------------------------------------------------------

// One of the four directions traffic arrives from, named for the leg the
// traffic faces (the `south` approach is southbound-facing traffic going north).
export enum Approach {
  North = "north",
  South = "south",
  East = "east",
  West = "west",
}

// A signal's state for one movement.
export enum SignalState {
  Red = "red",
  Yellow = "yellow",
  Green = "green",
  FlashingYellow = "flashing-yellow",
}

// A signalized flow through the intersection for an approach.
export enum Movement {
  Through = "through",
  Left = "left",
}

// Which way a car turns out of its approach.
export enum TurnDirection {
  Left = "left",
  Right = "right",
}

// ---------------------------------------------------------------------------
// Game-loop contract: every component can advance its state and draw itself.
// ---------------------------------------------------------------------------
export interface Component {
  update(dt: number): void;
  render(ctx: CanvasRenderingContext2D): void;
}

// ---------------------------------------------------------------------------
// Scene — the pure geometry + camera/projection service injected into every
// component. No DOM, no canvas (ctx flows only through render). Mockable.
// ---------------------------------------------------------------------------
export interface Projected {
  x: number;
  y: number;
  depth: number;
}

export interface Scene {
  // world -> screen
  project(x: number, y: number, z: number): Projected;
  // pixels-per-world-unit at a given depth (for line widths / sprite sizes)
  pxAt(depth: number): number;
  // leg-local (d, s) -> world [x, y]
  legXY(approach: Approach, d: number, s: number): [number, number];
  // recompute the fit for a new canvas size
  setViewport(w: number, h: number): void;
}

// ---------------------------------------------------------------------------
// Read-only view of signal state, injected into Cars for future obedience.
// ---------------------------------------------------------------------------
export interface SignalView {
  stateOf(approach: Approach, movement: Movement): SignalState;
}

// ---------------------------------------------------------------------------
// Demand sensor: whether a car is waiting for a given approach + movement.
// Produced by Cars, consumed by the Controller.
// ---------------------------------------------------------------------------
export interface LaneSensor {
  demand(approach: Approach, movement: Movement): boolean;
}

// ---------------------------------------------------------------------------
// Public API surfaced as window.intersection (the Controller's only handle).
// ---------------------------------------------------------------------------
export interface IntersectionApi {
  setSignal(approach: Approach, movement: Movement, state: SignalState): void;
  setTurnChance(
    approach: Approach,
    direction: TurnDirection,
    chance: number,
  ): void;
  demand(approach: Approach, movement: Movement): boolean;
}
