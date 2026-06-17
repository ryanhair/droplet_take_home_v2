// ---------------------------------------------------------------------------
// traffic_controller.ts — the external Controller (ADR-0001).
//
// This is a CLIENT of the Simulation, not part of it. It owns signal-timing
// policy: read demand via window.intersection.demand(...) and drive the lights
// via window.intersection.setSignal(...). The real timing logic is yours.
// ---------------------------------------------------------------------------
import { Approach, Movement, SignalState } from "./types";

const api = window.intersection;

//   api.setTurnChance(Approach.North, TurnDirection.Left, 0.25);
//
// Example call (the public API is fully in place by the time this runs):
// api.setSignal(Approach.North, Movement.Through, SignalState.Green);
// if (api.demand(Approach.North, Movement.Through)) {}

type Node = () => boolean;

const Sequence = (nodes: Node[]) => () => {
  for (const node of nodes) {
    if (!node()) {
      return false;
    }
  }
  return true;
};

const Selector = (nodes: Node[]) => () => {
  for (const node of nodes) {
    if (node()) {
      return true;
    }
  }
  return false;
};

enum IntersectionState {
  NorthSouthLeft,
  NorthSouth,
  EastWestLeft,
  EastWest,
  Stopped,
}

function clearSignals() {
  api.setSignal(Approach.North, Movement.Left, SignalState.Red);
  api.setSignal(Approach.South, Movement.Left, SignalState.Red);
  api.setSignal(Approach.East, Movement.Left, SignalState.Red);
  api.setSignal(Approach.West, Movement.Left, SignalState.Red);
  api.setSignal(Approach.North, Movement.Through, SignalState.Red);
  api.setSignal(Approach.South, Movement.Through, SignalState.Red);
  api.setSignal(Approach.East, Movement.Through, SignalState.Red);
  api.setSignal(Approach.West, Movement.Through, SignalState.Red);
}

function updateSignals(phase: IntersectionState, isYellow: boolean) {
  const signalState = isYellow ? SignalState.Yellow : SignalState.Green;
  if (phase === IntersectionState.NorthSouthLeft) {
    api.setSignal(Approach.North, Movement.Left, signalState);
    api.setSignal(Approach.South, Movement.Left, signalState);
  } else if (phase === IntersectionState.EastWestLeft) {
    api.setSignal(Approach.East, Movement.Left, signalState);
    api.setSignal(Approach.West, Movement.Left, signalState);
  } else if (phase === IntersectionState.NorthSouth) {
    api.setSignal(Approach.North, Movement.Through, signalState);
    api.setSignal(Approach.South, Movement.Through, signalState);
  } else if (phase === IntersectionState.EastWest) {
    api.setSignal(Approach.East, Movement.Through, signalState);
    api.setSignal(Approach.West, Movement.Through, signalState);
  }
}

const intersection = {
  order: [
    IntersectionState.NorthSouthLeft,
    IntersectionState.NorthSouth,
    IntersectionState.EastWestLeft,
    IntersectionState.EastWest,
  ],
  current: IntersectionState.NorthSouthLeft,
  isYellow: false,
  elapsed: 0,
  yellowDuration: 3, // seconds
  greenDuration: 6,
  arrowDuration: 2,
};

const setPhase = (phase: IntersectionState, isYellow: boolean) => {
  intersection.current = phase;
  intersection.isYellow = isYellow;
  intersection.elapsed = 0;
};

const isTimerExpired = () => {
  return (
    intersection.elapsed >=
    (intersection.isYellow
      ? intersection.yellowDuration
      : intersection.current === IntersectionState.NorthSouthLeft ||
          intersection.current === IntersectionState.EastWestLeft
        ? intersection.arrowDuration
        : intersection.greenDuration)
  );
};

const advance = () => {
  if (!intersection.isYellow) {
    setPhase(intersection.current, true);
    return true;
  }

  const index = intersection.order.indexOf(intersection.current);
  setPhase(intersection.order[(index + 1) % intersection.order.length], false);
  return true;
};

const tick = () => {
  clearSignals();
  updateSignals(intersection.current, intersection.isYellow);
  intersection.elapsed++;
  return true;
};

const changePhaseBranch = Sequence([isTimerExpired, advance]);
const defaultBranch = tick;

const tree = Selector([changePhaseBranch, defaultBranch]);

setInterval(tree, 1000);

export {};
