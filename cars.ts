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
  TurnDirection,
  type Component,
  type Scene,
} from "./types";
import { LANE_INNER } from "./scene";

const CAR_LEN = 30,
  CAR_WID = 16,
  CAR_Z = 9; // lifted slightly off the road so it reads as a car

// --- Car ------------------------------------------------------------------
// render depends on exactly these fields; update() must populate them. The user
// may add movement fields (speed, lane, turn config, phase, …) freely.
export interface Car {
  active: boolean;
  x: number;
  y: number;
  heading: [number, number]; // unit vector along travel
  color: string;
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

export class Cars implements Component {
  // Object pool: reuse retired cars; grow only when all are in use.
  private pool: Car[] = [];

  // Per-approach probability that a car pulls into the left- / right-turn lane.
  private leftTurnChance: Record<Approach, number> = {
    [Approach.North]: 0.2,
    [Approach.South]: 0.2,
    [Approach.East]: 0.2,
    [Approach.West]: 0.2,
  };
  private rightTurnChance: Record<Approach, number> = {
    [Approach.North]: 0.2,
    [Approach.South]: 0.2,
    [Approach.East]: 0.2,
    [Approach.West]: 0.2,
  };

  private seeded = false;

  constructor(private scene: Scene) {}

  // --- pool ---------------------------------------------------------------
  private acquire(): Car {
    for (const c of this.pool) if (!c.active) return c;
    const c: Car = { active: false, x: 0, y: 0, heading: [0, 1], color: "#fff" };
    this.pool.push(c);
    return c;
  }

  private release(c: Car): void {
    c.active = false;
  }

  // --- public mechanism ---------------------------------------------------
  setTurnChance(approach: Approach, direction: TurnDirection, chance: number): void {
    const table =
      direction === TurnDirection.Left ? this.leftTurnChance : this.rightTurnChance;
    table[approach] = chance;
  }

  // Whether a car is waiting at the stop line for this approach + movement.
  // TODO(you): demand — derive from waiting cars once movement lands.
  demand(_approach: Approach, _movement: Movement): boolean {
    return false;
  }

  // --- game-loop contract -------------------------------------------------
  // TODO(you): movement — spawning, advancing, lane changes, turns, retiring,
  // and obeying signals. The stub below seeds a few stationary cars (one per
  // approach, in the inner through lane) so render() is visibly exercised.
  update(_dt: number): void {
    if (this.seeded) return;
    this.seeded = true;
    // (world x, world y, heading toward the intersection) per approach
    const seeds: { x: number; y: number; heading: [number, number] }[] = [
      { x: LANE_INNER, y: -220, heading: [0, 1] }, // south approach, northbound
      { x: -LANE_INNER, y: 220, heading: [0, -1] }, // north approach, southbound
      { x: 220, y: LANE_INNER, heading: [-1, 0] }, // east approach, westbound
      { x: -220, y: -LANE_INNER, heading: [1, 0] }, // west approach, eastbound
    ];
    for (const s of seeds) {
      const c = this.acquire();
      c.active = true;
      c.x = s.x;
      c.y = s.y;
      c.heading = s.heading;
      c.color = pickColor();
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
