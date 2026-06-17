// ---------------------------------------------------------------------------
// cars.ts — the Cars component: a single fleet that owns the whole car pool.
// Cars spawn at the far end of an approach, travel a through lane, and may turn
// left or right through the intersection.
//
// Ownership (see PLAN.md): the AGENT builds the Car type, the pool, the color
// table, render(), turn-chance storage, and the class skeleton. The USER owns
// the movement logic in update() and the demand() sensor — both stubbed here.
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
import { FAR, HALF, LANE_INNER, LANE_OUTER } from "./scene";

const CAR_LEN = 30,
  CAR_WID = 16,
  CAR_Z = 9, // lifted slightly off the road so it reads as a car
  CAR_GAP = 5; // gap between cars

// --- Car ------------------------------------------------------------------
// render depends on exactly these fields; update() must populate them. The user
// may add movement fields (speed, lane, turn config, phase, …) freely.
export interface Car {
  active: boolean;
  x: number;
  y: number;
  heading: [number, number]; // unit vector along travel
  desiredSpeed: number;
  currentSpeed: number;
  color: string;
  lane: number;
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
  // The rate at which cars spawn at this approach (in cars per second).
  spawnRate: number;
  // The variance in the spawn rate (in cars per second).
  spawnVariance: number;
  timeToNextSpawn: number | null;
  // Set of cars at this approach, in order of appearance. We use a set for ease of removal.
  // Sets are guaranteed to preserve insertion order in JS.
  cars: Car[];
};

export class Cars implements Component {
  // Object pool: reuse retired cars; grow only when all are in use.
  private pool: Car[] = [];

  private approachData: Record<Approach, ApproachData> = {
    [Approach.North]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 1.2,
      spawnVariance: 0.8,
      timeToNextSpawn: null,
      cars: [],
    },
    [Approach.South]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 1,
      spawnVariance: 0.5,
      timeToNextSpawn: null,
      cars: [],
    },
    [Approach.East]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 1,
      spawnVariance: 0.5,
      timeToNextSpawn: null,
      cars: [],
    },
    [Approach.West]: {
      leftTurnChance: 0.2,
      rightTurnChance: 0.2,
      spawnRate: 1,
      spawnVariance: 0.5,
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
      heading: APPROACH_TO_HEADING[Approach.North],
      desiredSpeed: 60,
      currentSpeed: 0,
      color: "#fff",
      lane: 0,
    };
    this.pool.push(c);
    return c;
  }

  private release(c: Car): void {
    c.active = false;
    c.currentSpeed = 0;
    c.lane = 0;
  }

  private getSpawnInterval(approach: Approach): number {
    const data = this.approachData[approach];
    return 1 / data.spawnRate + (Math.random() - 0.5) * data.spawnVariance;
  }

  private getSpawnPosition(approach: Approach, lane: number): [number, number] {
    return this.scene.legXY(approach, FAR + CAR_LEN, lane);
  }

  private move(c: Car, dt: number): void {
    const [hx, hy] = c.heading;
    c.x += hx * c.currentSpeed * dt;
    c.y += hy * c.currentSpeed * dt;
  }

  private isBeforeIntersection(c: Car, approach: Approach): boolean {
    return (
      (approach === Approach.North &&
        c.y > this.scene.legXY(approach, HALF, c.lane)[1]) ||
      (approach === Approach.South &&
        c.y < this.scene.legXY(approach, HALF, c.lane)[1]) ||
      (approach === Approach.East &&
        c.x < this.scene.legXY(approach, HALF, c.lane)[0]) ||
      (approach === Approach.West &&
        c.x > this.scene.legXY(approach, HALF, c.lane)[0])
    );
  }

  // --- public mechanism ---------------------------------------------------
  setTurnChance(
    approach: Approach,
    direction: TurnDirection,
    chance: number,
  ): void {
    const approachData = this.approachData[approach];
    if (direction === TurnDirection.Left) {
      approachData.leftTurnChance = chance;
    } else {
      approachData.rightTurnChance = chance;
    }
  }

  // Whether a car is waiting at the stop line for this approach + movement.
  // TODO(you): demand — derive from waiting cars once movement lands.
  demand(_approach: Approach, _movement: Movement): boolean {
    return false;
  }

  private distanceToCar(car: Car, carAhead: Car): number {
    if (!carAhead) return Infinity;
    return Math.hypot(car.x - carAhead.x, car.y - carAhead.y);
  }

  private shouldSlow(approach: Approach, car: Car, carAhead: Car): boolean {
    // Car should slow down if the car ahead is too close, and the car is moving faster than the car ahead.
    // min distance is based on the speed of the car relative to the car ahead, converted to a distance.
    if (carAhead) {
      const minDistance =
        CAR_LEN + CAR_GAP + (car.currentSpeed - carAhead.currentSpeed);
      if (this.distanceToCar(car, carAhead) < minDistance) {
        return true;
      }
    }
    let dist =
      approach === Approach.North || approach === Approach.South
        ? car.y - this.scene.legXY(approach, HALF + CAR_LEN * 2, car.lane)[1]
        : car.x - this.scene.legXY(approach, HALF + CAR_LEN * 2, car.lane)[0];
    // dist -= CAR_LEN + CAR_GAP;
    return (
      this.signals.stateOf(approach, Movement.Through) !== SignalState.Green &&
      dist < 100 &&
      dist > 0
    );
  }

  // --- game-loop contract -------------------------------------------------
  // TODO(you): movement — spawning, advancing, lane changes, turns, retiring,
  // and obeying signals. The stub below seeds a few stationary cars (one per
  // approach, in the inner through lane) so render() is visibly exercised.
  update(_dt: number): void {
    // We first retire any cars that have left the scene.
    for (const c of this.pool) {
      if (!c.active) continue;
      const farPlusCarLength = FAR + CAR_LEN;
      if (
        c.x < -farPlusCarLength ||
        c.x > farPlusCarLength ||
        c.y < -farPlusCarLength ||
        c.y > farPlusCarLength
      ) {
        this.release(c);
      }
    }

    for (const [approach, data] of Object.entries(this.approachData) as [
      Approach,
      ApproachData,
    ][]) {
      // remove any inactive cars
      data.cars = data.cars.filter((c) => c.active);
      // check if it's time to spawn a new car
      if (data.timeToNextSpawn === null) {
        data.timeToNextSpawn = this.getSpawnInterval(approach);
      }
      data.timeToNextSpawn -= _dt;
      if (data.timeToNextSpawn <= 0) {
        // Spawn a new car
        const car = this.acquire();
        car.active = true;
        car.lane = Math.random() < 0.5 ? LANE_INNER : LANE_OUTER;
        car.currentSpeed = car.desiredSpeed;
        data.cars.push(car);
        // Set the initial position and heading of the car
        const [x, y] = this.getSpawnPosition(approach, car.lane);
        car.x = x;
        car.y = y;
        car.heading = APPROACH_TO_HEADING[approach];
        car.color = pickColor();
        data.timeToNextSpawn = this.getSpawnInterval(approach);
      }
      // Move the cars
      // Now we update the positions of all active cars.
      const carsInLane = Object.groupBy(data.cars, (c) => c.lane);
      for (const cars of Object.values(carsInLane) as [Car[]]) {
        for (let i = 0; i < cars.length; i++) {
          const c = cars[i];
          const carAhead = cars[i - 1];
          if (this.shouldSlow(approach, c, carAhead)) {
            c.currentSpeed = Math.max(0, c.currentSpeed - c.desiredSpeed * _dt);
          } else {
            c.currentSpeed = Math.min(
              c.desiredSpeed,
              c.currentSpeed + c.desiredSpeed * _dt,
            );
          }
        }
        // Update the position of the car based on its heading and speed
        for (const c of cars) {
          this.move(c, _dt);
        }
      }
    }

    // advancing

    // lane changes

    // turns

    // retiring

    // obeying signals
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
