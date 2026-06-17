// ---------------------------------------------------------------------------
// cars.ts — the Cars component: a single fleet that owns the whole car pool.
// Cars spawn at the far end of an approach, travel a through lane, obey the
// signal for their movement, and may turn left or right through the
// intersection via a 3-phase path (approach/merge -> 90° arc -> exit).
//
// Signal obedience (per project decisions):
//   - straight + right turns obey the THROUGH signal (no right-on-red)
//   - left turns obey the LEFT signal (protected lefts)
//   - once a car crosses the stop line it is committed and ignores the light
// No in-box collision/yield modeling: cars may overlap inside the box; only
// same-lane following distance applies on approach.
// ---------------------------------------------------------------------------
import {
  Approach,
  Movement,
  SignalState,
  TurnDirection,
  type Component,
  type Scene,
  type SignalView,
} from "./types";
import {
  FAR,
  HALF,
  LANE_INNER,
  LANE_OUTER,
  LANE_LEFT,
  LANE_RIGHT,
} from "./scene";

const CAR_LEN = 30,
  CAR_WID = 16,
  CAR_Z = 9, // lifted slightly off the road so it reads as a car
  CAR_GAP = 5; // gap to keep behind the car ahead

// Stop the car's center here so its front rests at the painted line (d = HALF).
const STOP_D = HALF + CAR_LEN / 2;
// Cars are treated as "waiting" (for demand sensing) at/under this speed.
const WAIT_SPEED = 1;

// --- Turn geometry (ported from the original cars.js) ----------------------
// Lateral-merge window: hold the through lane until LC_START, then smoothstep
// into the turn lane by LC_END (both measured as distance-ahead-of-center d).
const LC_START = 300,
  LC_END = 160;
function laneChangeLat(d: number, from: number, to: number): number {
  if (d >= LC_START) return from;
  if (d <= LC_END) return to;
  const t = (LC_START - d) / (LC_START - LC_END);
  return from + (to - from) * (t * t * (3 - 2 * t)); // smoothstep
}

const HP = Math.PI / 2;
// Left: inner through lane -> center, a wide CCW arc onto the cross street's
// inner lane. Right: outer through lane -> right-turn lane, a tight CW arc onto
// the cross street's outer lane. One quarter-circle config per approach.
const LT_R = 100,
  LT_DA = LT_R - LANE_INNER; // 62: distance-ahead-of-center to begin the arc
const RT_R = 40,
  RT_DA = LANE_OUTER + RT_R, // 116
  RT_C = LANE_RIGHT + RT_R; // 154: arc-center offset

type TurnConfig = {
  cx: number;
  cy: number;
  r: number;
  dir: number; // +1 = CCW (left), -1 = CW (right)
  t0: number; // arc start angle
  t1: number; // arc end angle
  dA: number; // distance-ahead-of-center at which the arc begins
  exit: [number, number]; // exit heading (unit vector)
};

const LEFT_TURNS: Record<Approach, TurnConfig> = {
  [Approach.South]: {
    cx: -LT_R,
    cy: -LT_DA,
    r: LT_R,
    dir: 1,
    t0: 0,
    t1: HP,
    dA: LT_DA,
    exit: [-1, 0],
  },
  [Approach.North]: {
    cx: LT_R,
    cy: LT_DA,
    r: LT_R,
    dir: 1,
    t0: 2 * HP,
    t1: 3 * HP,
    dA: LT_DA,
    exit: [1, 0],
  },
  [Approach.West]: {
    cx: -LT_DA,
    cy: LT_R,
    r: LT_R,
    dir: 1,
    t0: 3 * HP,
    t1: 4 * HP,
    dA: LT_DA,
    exit: [0, 1],
  },
  [Approach.East]: {
    cx: LT_DA,
    cy: -LT_R,
    r: LT_R,
    dir: 1,
    t0: HP,
    t1: 2 * HP,
    dA: LT_DA,
    exit: [0, -1],
  },
};
const RIGHT_TURNS: Record<Approach, TurnConfig> = {
  [Approach.South]: {
    cx: RT_C,
    cy: -RT_DA,
    r: RT_R,
    dir: -1,
    t0: 2 * HP,
    t1: HP,
    dA: RT_DA,
    exit: [1, 0],
  },
  [Approach.North]: {
    cx: -RT_C,
    cy: RT_DA,
    r: RT_R,
    dir: -1,
    t0: 0,
    t1: -HP,
    dA: RT_DA,
    exit: [-1, 0],
  },
  [Approach.East]: {
    cx: RT_DA,
    cy: RT_C,
    r: RT_R,
    dir: -1,
    t0: -HP,
    t1: -2 * HP,
    dA: RT_DA,
    exit: [0, 1],
  },
  [Approach.West]: {
    cx: -RT_DA,
    cy: -RT_C,
    r: RT_R,
    dir: -1,
    t0: HP,
    t1: 0,
    dA: RT_DA,
    exit: [0, -1],
  },
};

// --- Car ------------------------------------------------------------------
// render depends on: active, x, y, heading (unit vector), color.
type Phase = "approach" | "arc" | "exit";
export interface Car {
  active: boolean;
  x: number;
  y: number;
  heading: [number, number]; // unit vector along travel
  desiredSpeed: number;
  currentSpeed: number;
  color: string;
  // movement bookkeeping
  approach: Approach;
  lane: number; // spawn through-lane (LANE_INNER | LANE_OUTER)
  turn: TurnDirection | null; // intended maneuver (null = straight)
  phase: Phase;
  d: number; // distance ahead of center (approach phase)
  theta: number; // current arc angle (arc phase)
}

// --- Colors (hex + weight of occurrence) ----------------------------------
const CAR_COLORS: { c: string; w: number }[] = [
  { c: "#e9ebef", w: 0.35 }, // white
  { c: "#16181d", w: 0.15 }, // black
  { c: "#d23b30", w: 0.1 }, // red
  { c: "#2f9e44", w: 0.1 }, // green
  { c: "#3b74d2", w: 0.1 }, // blue
  { c: "#9aa3af", w: 0.15 }, // silver
  { c: "#e6c020", w: 0.05 }, // yellow
];
function pickColor(): string {
  let r = Math.random();
  for (const k of CAR_COLORS) if ((r -= k.w) <= 0) return k.c;
  return CAR_COLORS[0].c;
}

const APPROACH_TO_HEADING: Record<Approach, [number, number]> = {
  [Approach.North]: [0, -1],
  [Approach.South]: [0, 1],
  [Approach.East]: [-1, 0],
  [Approach.West]: [1, 0],
};

type ApproachData = {
  leftTurnChance: number;
  rightTurnChance: number;
  // spawn rate (cars/sec) and its uniform +/- variance
  spawnRate: number;
  spawnVariance: number;
  timeToNextSpawn: number | null;
  // active cars on this approach, in spawn order (front of queue first)
  cars: Car[];
};

export class Cars implements Component {
  // Object pool: reuse retired cars; grow only when all are in use.
  private pool: Car[] = [];

  private approachData: Record<Approach, ApproachData> = {
    [Approach.North]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 0.6,
      spawnVariance: 1.3,
      timeToNextSpawn: null,
      cars: [],
    },
    [Approach.South]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 0.8,
      spawnVariance: 2.2,
      timeToNextSpawn: null,
      cars: [],
    },
    [Approach.East]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 0.4,
      spawnVariance: 1.5,
      timeToNextSpawn: null,
      cars: [],
    },
    [Approach.West]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 0.4,
      spawnVariance: 2.5,
      timeToNextSpawn: null,
      cars: [],
    },
  };

  constructor(
    private scene: Scene,
    private signals: SignalView,
  ) {}

  // --- pool ---------------------------------------------------------------
  private acquire(): Car {
    for (const c of this.pool) if (!c.active) return c;
    const c: Car = {
      active: false,
      x: 0,
      y: 0,
      heading: [0, 1],
      desiredSpeed: 100,
      currentSpeed: 0,
      color: "#fff",
      approach: Approach.North,
      lane: LANE_INNER,
      turn: null,
      phase: "approach",
      d: 0,
      theta: 0,
    };
    this.pool.push(c);
    return c;
  }

  private release(c: Car): void {
    c.active = false;
    c.currentSpeed = 0;
  }

  private getSpawnInterval(approach: Approach): number {
    const data = this.approachData[approach];
    return 1 / data.spawnRate + (Math.random() - 0.5) * data.spawnVariance;
  }

  // --- public mechanism ---------------------------------------------------
  setTurnChance(
    approach: Approach,
    direction: TurnDirection,
    chance: number,
  ): void {
    const data = this.approachData[approach];
    if (direction === TurnDirection.Left) data.leftTurnChance = chance;
    else data.rightTurnChance = chance;
  }

  // The signal movement a car obeys: left turns -> Left; straight/right -> Through.
  private governingMovement(c: Car): Movement {
    return c.turn === TurnDirection.Left ? Movement.Left : Movement.Through;
  }

  // Whether a car is waiting at the stop line for this approach + movement.
  demand(approach: Approach, movement: Movement): boolean {
    return this.approachData[approach].cars.some(
      (c) =>
        c.active &&
        c.phase === "approach" &&
        c.currentSpeed <= WAIT_SPEED &&
        c.d - STOP_D > -CAR_LEN && // at or before the line (not yet committed)
        this.governingMovement(c) === movement,
    );
  }

  // --- movement helpers ---------------------------------------------------
  // Queue key: turning cars peel into their own turn-lane queue so a car waiting
  // to turn doesn't block straight traffic in the through lane it spawned in.
  private laneKey(c: Car): string {
    if (c.turn === TurnDirection.Left) return "L";
    if (c.turn === TurnDirection.Right) return "R";
    return c.lane === LANE_INNER ? "TI" : "TO";
  }

  private canProceed(state: SignalState): boolean {
    return state === SignalState.Green || state === SignalState.FlashingYellow;
  }

  // Stop for a red/yellow light only while still approaching the line. Brakes
  // "just in time" (kinematic stopping distance) so the car halts near the line
  // rather than far short of it.
  private blockedBySignal(c: Car): boolean {
    if (c.phase !== "approach") return false; // committed once turning
    const dist = c.d - STOP_D;
    if (dist <= 0) return false; // already crossed the line
    if (
      this.canProceed(
        this.signals.stateOf(c.approach, this.governingMovement(c)),
      )
    )
      return false;
    const stopDist = (c.currentSpeed * c.currentSpeed) / (2 * c.desiredSpeed);
    return dist <= stopDist + CAR_LEN;
  }

  // Keep a speed-dependent following gap behind the car ahead in the same queue.
  private blockedByCar(c: Car, ahead: Car | undefined): boolean {
    if (!ahead || ahead.phase !== "approach") return false;
    const gap = Math.hypot(c.x - ahead.x, c.y - ahead.y);
    const minGap =
      CAR_LEN + CAR_GAP + Math.max(0, c.currentSpeed - ahead.currentSpeed);
    return gap < minGap;
  }

  // Advance one car by dt through its current phase, then refresh heading from
  // the actual motion (so it rotates naturally through the arc/merge).
  private advance(c: Car, dt: number): void {
    const px = c.x,
      py = c.y;
    if (c.phase === "approach") {
      c.d -= c.currentSpeed * dt;
      const s = c.turn
        ? laneChangeLat(
            c.d,
            c.lane,
            c.turn === TurnDirection.Left ? LANE_LEFT : LANE_RIGHT,
          )
        : c.lane;
      [c.x, c.y] = this.scene.legXY(c.approach, c.d, s);
      if (c.turn) {
        const cfg = (c.turn === TurnDirection.Left ? LEFT_TURNS : RIGHT_TURNS)[
          c.approach
        ];
        if (c.d <= cfg.dA) {
          c.phase = "arc";
          c.theta = cfg.t0;
        }
      }
    } else if (c.phase === "arc") {
      const cfg = (c.turn === TurnDirection.Left ? LEFT_TURNS : RIGHT_TURNS)[
        c.approach
      ];
      c.theta += cfg.dir * (c.currentSpeed / cfg.r) * dt;
      const done = cfg.dir > 0 ? c.theta >= cfg.t1 : c.theta <= cfg.t1;
      if (done) {
        c.theta = cfg.t1;
        c.phase = "exit";
        c.heading = cfg.exit;
      }
      c.x = cfg.cx + cfg.r * Math.cos(c.theta);
      c.y = cfg.cy + cfg.r * Math.sin(c.theta);
    } else {
      c.x += c.heading[0] * c.currentSpeed * dt;
      c.y += c.heading[1] * c.currentSpeed * dt;
    }
    const dx = c.x - px,
      dy = c.y - py,
      m = Math.hypot(dx, dy);
    if (m > 1e-3) c.heading = [dx / m, dy / m]; // keep last heading when stopped
  }

  private spawn(approach: Approach, data: ApproachData): void {
    const car = this.acquire();
    car.active = true;
    car.approach = approach;
    car.lane = Math.random() < 0.5 ? LANE_INNER : LANE_OUTER;
    // inner lane may turn left; outer lane may turn right; else straight
    if (car.lane === LANE_INNER && Math.random() < data.leftTurnChance)
      car.turn = TurnDirection.Left;
    else if (car.lane === LANE_OUTER && Math.random() < data.rightTurnChance)
      car.turn = TurnDirection.Right;
    else car.turn = null;
    car.phase = "approach";
    car.d = FAR + CAR_LEN;
    car.theta = 0;
    car.heading = APPROACH_TO_HEADING[approach];
    car.currentSpeed = car.desiredSpeed;
    car.color = pickColor();
    [car.x, car.y] = this.scene.legXY(approach, car.d, car.lane);
    data.cars.push(car);
  }

  // --- game-loop contract -------------------------------------------------
  update(dt: number): void {
    const bound = FAR + CAR_LEN;
    for (const [approach, data] of Object.entries(this.approachData) as [
      Approach,
      ApproachData,
    ][]) {
      // retire cars that have left the scene, then drop them from the queue
      for (const c of data.cars) {
        if (Math.abs(c.x) > bound || Math.abs(c.y) > bound) this.release(c);
      }
      data.cars = data.cars.filter((c) => c.active);

      // spawn on the per-approach timer
      if (data.timeToNextSpawn === null)
        data.timeToNextSpawn = this.getSpawnInterval(approach);
      data.timeToNextSpawn -= dt;
      if (data.timeToNextSpawn <= 0) {
        this.spawn(approach, data);
        data.timeToNextSpawn = this.getSpawnInterval(approach);
      }

      // per queue: set speed (signal + following), then advance
      const queues = Object.groupBy(data.cars, (c) => this.laneKey(c));
      for (const queue of Object.values(queues)) {
        if (!queue) continue;
        for (let i = 0; i < queue.length; i++) {
          const c = queue[i];
          const slow =
            this.blockedBySignal(c) || this.blockedByCar(c, queue[i - 1]);
          const a = c.desiredSpeed; // accel/decel magnitude
          c.currentSpeed = slow
            ? Math.max(0, c.currentSpeed - a * dt)
            : Math.min(c.desiredSpeed, c.currentSpeed + a * dt);
        }
        for (const c of queue) this.advance(c, dt);
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    for (const c of this.pool) {
      if (!c.active) continue;
      let [hx, hy] = c.heading;
      let m = Math.hypot(hx, hy);
      if (m < 1e-4) {
        hx = 0;
        hy = 1;
        m = 1;
      }
      const ax = hx / m,
        ay = hy / m, // unit vector along travel
        px = -ay,
        py = ax, // perpendicular (across)
        hl = CAR_LEN / 2,
        hw = CAR_WID / 2;
      const corners: [number, number][] = [
        [c.x + ax * hl + px * hw, c.y + ay * hl + py * hw],
        [c.x + ax * hl - px * hw, c.y + ay * hl - py * hw],
        [c.x - ax * hl - px * hw, c.y - ay * hl - py * hw],
        [c.x - ax * hl + px * hw, c.y - ay * hl + py * hw],
      ];
      ctx.beginPath();
      corners.forEach(([x, y], i) => {
        const p = this.scene.project(x, y, CAR_Z);
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = c.color;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(0,0,0,.35)";
      ctx.stroke();
    }
  }
}
