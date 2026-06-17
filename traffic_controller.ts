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
// api.setSignal(Approach.North, Movement.Through, SignalState.Green);
// if (api.demand(Approach.North, Movement.Through)) {}

enum IntersectionState {
  Stopped,
  NorthSouth,
  NorthSouthYellow,
  EastWest,
  EastWestYellow,
}

function getNextState(current: IntersectionState): IntersectionState {
  if (current === IntersectionState.Stopped) {
    return IntersectionState.NorthSouth;
  } else if (current === IntersectionState.NorthSouth) {
    return IntersectionState.NorthSouthYellow;
  } else if (current === IntersectionState.NorthSouthYellow) {
    return IntersectionState.EastWest;
  } else if (current === IntersectionState.EastWest) {
    return IntersectionState.EastWestYellow;
  } else if (current === IntersectionState.EastWestYellow) {
    return IntersectionState.NorthSouth;
  } else {
    return IntersectionState.Stopped;
  }
}

function switchSignals(state: IntersectionState): void {
  switch (state) {
    case IntersectionState.NorthSouth:
      api.setSignal(Approach.North, Movement.Through, SignalState.Green);
      api.setSignal(Approach.South, Movement.Through, SignalState.Green);
      api.setSignal(Approach.East, Movement.Through, SignalState.Red);
      api.setSignal(Approach.West, Movement.Through, SignalState.Red);
      break;
    case IntersectionState.NorthSouthYellow:
      api.setSignal(Approach.North, Movement.Through, SignalState.Yellow);
      api.setSignal(Approach.South, Movement.Through, SignalState.Yellow);
      api.setSignal(Approach.East, Movement.Through, SignalState.Red);
      api.setSignal(Approach.West, Movement.Through, SignalState.Red);
      break;
    case IntersectionState.EastWest:
      api.setSignal(Approach.North, Movement.Through, SignalState.Red);
      api.setSignal(Approach.South, Movement.Through, SignalState.Red);
      api.setSignal(Approach.East, Movement.Through, SignalState.Green);
      api.setSignal(Approach.West, Movement.Through, SignalState.Green);
      break;
    case IntersectionState.EastWestYellow:
      api.setSignal(Approach.North, Movement.Through, SignalState.Red);
      api.setSignal(Approach.South, Movement.Through, SignalState.Red);
      api.setSignal(Approach.East, Movement.Through, SignalState.Yellow);
      api.setSignal(Approach.West, Movement.Through, SignalState.Yellow);
      break;
    case IntersectionState.Stopped:
      api.setSignal(Approach.North, Movement.Through, SignalState.Red);
      api.setSignal(Approach.South, Movement.Through, SignalState.Red);
      api.setSignal(Approach.East, Movement.Through, SignalState.Red);
      api.setSignal(Approach.West, Movement.Through, SignalState.Red);
      break;
  }
}

function runTimer(state: IntersectionState) {
  const next = getNextState(state);
  if (
    next === IntersectionState.EastWest ||
    next === IntersectionState.NorthSouth
  ) {
    setTimeout(() => runTimer(next), 7000);
  } else {
    setTimeout(() => runTimer(next), 5000);
  }
  switchSignals(next);
}

runTimer(IntersectionState.Stopped);

export {};
