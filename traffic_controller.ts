// ---------------------------------------------------------------------------
// traffic_controller.ts — the external Controller (ADR-0001).
//
// This is a CLIENT of the Simulation, not part of it. It owns signal-timing
// policy: read demand via window.intersection.demand(...) and drive the lights
// via window.intersection.setSignal(...). The real timing logic is yours.
// ---------------------------------------------------------------------------
import { Approach, Movement, SignalState } from "./types";

const api = window.intersection;

// TODO(you): signal-timing policy — timer-driven changes, opposing left-turn
// phasing, vehicle sensors (api.demand(approach, movement)), and a pedestrian
// walk phase. Per-approach turn probabilities are also tunable here, e.g.
//   api.setTurnChance(Approach.North, TurnDirection.Left, 0.25);
//
// Example call (the public API is fully in place by the time this runs):
api.setSignal(Approach.North, Movement.Through, SignalState.Green);

export {};
