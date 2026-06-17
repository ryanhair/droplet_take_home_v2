// ---------------------------------------------------------------------------
// traffic_controller.ts — the external Controller (ADR-0001).
// ---------------------------------------------------------------------------
import { Approach, Movement, SignalState, type IntersectionApi } from "./types";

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

function clearSignals(api: IntersectionApi) {
  api.setSignal(Approach.North, Movement.Left, SignalState.Red);
  api.setSignal(Approach.South, Movement.Left, SignalState.Red);
  api.setSignal(Approach.East, Movement.Left, SignalState.Red);
  api.setSignal(Approach.West, Movement.Left, SignalState.Red);
  api.setSignal(Approach.North, Movement.Through, SignalState.Red);
  api.setSignal(Approach.South, Movement.Through, SignalState.Red);
  api.setSignal(Approach.East, Movement.Through, SignalState.Red);
  api.setSignal(Approach.West, Movement.Through, SignalState.Red);
}

function updateSignals(
  api: IntersectionApi,
  phase: IntersectionState,
  isYellow: boolean,
) {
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

const state = {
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
  isDisabled: false,
  isBlinkOn: false,
};

const setPhase = (phase: IntersectionState, isYellow: boolean) => {
  state.current = phase;
  state.isYellow = isYellow;
  state.elapsed = 0;
};

const isTimerExpired = () => {
  return (
    state.elapsed >=
    (state.isYellow
      ? state.yellowDuration
      : state.current === IntersectionState.NorthSouthLeft ||
          state.current === IntersectionState.EastWestLeft
        ? state.arrowDuration
        : state.greenDuration)
  );
};

const advance = () => {
  if (!state.isYellow) {
    setPhase(state.current, true);
    return true;
  }

  const index = state.order.indexOf(state.current);
  setPhase(state.order[(index + 1) % state.order.length], false);
  return true;
};

const isDisabled = () => state.isDisabled;

const setAllSignals = (api: IntersectionApi, state: SignalState) => {
  api.setSignal(Approach.North, Movement.Left, state);
  api.setSignal(Approach.South, Movement.Left, state);
  api.setSignal(Approach.East, Movement.Left, state);
  api.setSignal(Approach.West, Movement.Left, state);
  api.setSignal(Approach.North, Movement.Through, state);
  api.setSignal(Approach.South, Movement.Through, state);
  api.setSignal(Approach.East, Movement.Through, state);
  api.setSignal(Approach.West, Movement.Through, state);
};

const tick = (api: IntersectionApi) => {
  clearSignals(api);
  updateSignals(api, state.current, state.isYellow);
  state.elapsed++;
  return true;
};

const processBlinkingYellow = (api: IntersectionApi) => {
  state.isBlinkOn = !state.isBlinkOn;
  if (state.isBlinkOn) {
    state.isYellow = false;
    setAllSignals(api, SignalState.Yellow);
  } else {
    setAllSignals(api, SignalState.Off);
  }
  return true;
};

interface TrafficController {
  disable: () => void;
  enable: () => void;
}

export function buildTrafficController(
  api: IntersectionApi,
): TrafficController {
  const changePhaseBranch = Sequence([isTimerExpired, advance]);
  const defaultBranch = () => tick(api);
  const disabledBranch = Sequence([
    isDisabled,
    () => processBlinkingYellow(api),
  ]);

  const tree = Selector([disabledBranch, changePhaseBranch, defaultBranch]);

  setInterval(tree, 1000);

  return {
    disable: () => {
      state.isDisabled = true;
    },
    enable: () => {
      state.isDisabled = false;
    },
  };
}
