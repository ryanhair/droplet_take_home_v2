// ---------------------------------------------------------------------------
// roads.ts — the Roads component: grass, the intersection box, per-leg pavement,
// lane markings, and lane arrows. All geometry is authored once in leg-local
// (d, s) coords and rotated for every leg. Static: update() is a no-op.
// ---------------------------------------------------------------------------
import { Approach, type Component, type Scene } from "./types";
import { LEGS, HALF, FAR, TAPER, RAMP_N, RAMP_F } from "./scene";

const APPROACHES = Object.values(Approach);

// toward the intersection, for orienting lane arrows
const travelDir = (leg: Approach): [number, number] => [
  -LEGS[leg].out[0],
  -LEGS[leg].out[1],
];

// --- Lane markings (authored in (d, s); drawn for all four legs) ----------
const DASH_W: [number, number] = [20, 18];
const DASH_Y: [number, number] = [16, 15];
const WHITE = "#e6e9ee";
const LANE_WHITE = "#d7dbe0";
const YELLOW = "#e9c000";

// Lead-in line where the shared center lane ends: an S-curve that starts at the
// right edge of the shared lane (s=+19) going straight, eases into ~45° as it
// crosses left toward the intersection, then eases back to straight at the
// median (s=-19, now the left-turn side). smoothstep -> zero slope at the ends,
// steepest in the middle; L is tuned so the middle slope is exactly 45° (lateral
// span 38 over L=57 => max |ds/dd| = 1).
const LEADIN: [number, number][] = (() => {
  const L = 57;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const p = i / 16,
      ease = 3 * p * p - 2 * p * p * p;
    pts.push([TAPER - L * p, 19 - 38 * ease]);
  }
  return pts;
})();

interface Marking {
  pts: [number, number][];
  c: string;
  w: number;
  dash?: [number, number];
}

const MARKINGS: Marking[] = [
  // --- departing side: 2 through lanes (no turn lanes) ---
  { pts: [[HALF, -95], [FAR, -95]], c: WHITE, w: 3 }, // outer edge
  { pts: [[HALF, -57], [FAR, -57]], c: LANE_WHITE, w: 3, dash: DASH_W }, // lane divider
  // --- shared center turn lane (far half): solid yellow outside, dashed inside ---
  { pts: [[TAPER, -19], [FAR, -19]], c: YELLOW, w: 3 },
  { pts: [[TAPER, -13], [FAR, -13]], c: YELLOW, w: 2.4, dash: DASH_Y },
  { pts: [[TAPER, 13], [FAR, 13]], c: YELLOW, w: 2.4, dash: DASH_Y },
  { pts: [[TAPER, 19], [FAR, 19]], c: YELLOW, w: 3 },
  // --- near half: center lane has ended -> double-yellow median ---
  { pts: [[HALF, -21], [TAPER, -21]], c: YELLOW, w: 2.6 },
  { pts: [[HALF, -17], [TAPER, -17]], c: YELLOW, w: 2.6 },
  // --- approach: divider between the two through lanes (full length) ---
  { pts: [[HALF, 57], [FAR, 57]], c: LANE_WHITE, w: 3, dash: DASH_W },
  // --- near half: left-turn lane splits off the inner lane ---
  { pts: [[HALF, 19], [TAPER, 19]], c: LANE_WHITE, w: 3, dash: DASH_W },
  // --- lead-in line: shared lane's right edge sweeps left to the median ---
  { pts: LEADIN, c: YELLOW, w: 3 },
  // --- east edge: tapers outward near the intersection to add the right-turn lane ---
  { pts: [[HALF, 133], [RAMP_N, 133], [RAMP_F, 95], [FAR, 95]], c: WHITE, w: 3 },
  // --- near half: right-turn lane divider ---
  { pts: [[HALF, 95], [RAMP_N, 95]], c: LANE_WHITE, w: 3, dash: DASH_W },
  // --- stop line across the four approach lanes ---
  { pts: [[HALF, -19], [HALF, 133]], c: "#f2f2f2", w: 7 },
];

// Lane arrows near the stop line: left | through | through | right.
const ARROWS: { s: number; t: "left" | "straight" | "right" }[] = [
  { s: 0, t: "left" },
  { s: 38, t: "straight" },
  { s: 76, t: "straight" },
  { s: 114, t: "right" },
];
const ARROW_D = 182;

// Pavement outline: departing side + approach side + the right-turn bulge.
const PAVE: [number, number][] = [
  [HALF, -95],
  [FAR, -95],
  [FAR, 95],
  [RAMP_F, 95],
  [RAMP_N, 133],
  [HALF, 133],
];

export class Roads implements Component {
  constructor(private scene: Scene) {}

  update(_dt: number): void {
    // static geometry — nothing to advance
  }

  render(ctx: CanvasRenderingContext2D): void {
    this.drawGround(ctx);
    this.drawMarkings(ctx);
  }

  private fillQuad(
    ctx: CanvasRenderingContext2D,
    corners: [number, number][],
    color: string,
  ): void {
    ctx.beginPath();
    corners.forEach(([x, y], i) => {
      const p = this.scene.project(x, y, 0);
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  private drawGround(ctx: CanvasRenderingContext2D): void {
    // grass — cover the whole canvas in device pixels, ignoring the world transform
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#33502f";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();

    // intersection box
    this.fillQuad(
      ctx,
      [
        [-HALF, -HALF],
        [HALF, -HALF],
        [HALF, HALF],
        [-HALF, HALF],
      ],
      "#393d44",
    );

    // four approach legs (each a tapered pavement polygon)
    for (const leg of APPROACHES) {
      ctx.beginPath();
      PAVE.forEach(([d, s], i) => {
        const [wx, wy] = this.scene.legXY(leg, d, s);
        const p = this.scene.project(wx, wy, 0);
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = "#393d44";
      ctx.fill();
    }
  }

  // Draw a polyline authored in leg-local (d, s) coords.
  private legLine(
    ctx: CanvasRenderingContext2D,
    leg: Approach,
    pts: [number, number][],
    color: string,
    worldWidth: number,
    dash?: [number, number],
  ): void {
    let depthSum = 0;
    ctx.beginPath();
    pts.forEach(([d, s], i) => {
      const [wx, wy] = this.scene.legXY(leg, d, s);
      const p = this.scene.project(wx, wy, 0);
      depthSum += p.depth;
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.6, worldWidth * this.scene.pxAt(depthSum / pts.length));
    ctx.setLineDash(dash || []);
    ctx.lineCap = dash ? "butt" : "round";
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawMarkings(ctx: CanvasRenderingContext2D): void {
    for (const leg of APPROACHES) {
      for (const m of MARKINGS) this.legLine(ctx, leg, m.pts, m.c, m.w, m.dash);
      const u = travelDir(leg);
      for (const a of ARROWS)
        this.arrow(ctx, this.scene.legXY(leg, ARROW_D, a.s), u, a.t);
    }
  }

  // Draw a lane-marking arrow on the ground at world `pos`, traveling along `u`.
  // type: "left" | "straight" | "right".  v = left direction (u rotated +90°).
  private arrow(
    ctx: CanvasRenderingContext2D,
    pos: [number, number],
    u: [number, number],
    type: "left" | "straight" | "right",
  ): void {
    const v = [-u[1], u[0]]; // 90° CCW = driver's left
    // centerline in (forward, left) local coords. Kept compact so the arrow
    // (bend + head) stays well inside the half-lane (19 world units).
    let pts: [number, number][], headDir: [number, number];
    const headLen = 7,
      headW = 5;
    if (type === "straight") {
      pts = [[-16, 0], [10, 0]];
      headDir = [1, 0];
    } else if (type === "left") {
      pts = [[-16, 0], [3, 0], [3, 8]];
      headDir = [0, 1];
    } else {
      pts = [[-16, 0], [3, 0], [3, -8]];
      headDir = [0, -1];
    }

    const toWorld = (f: number, l: number): [number, number] => [
      pos[0] + u[0] * f + v[0] * l,
      pos[1] + u[1] * f + v[1] * l,
    ];
    const world = pts.map(([f, l]) => toWorld(f, l));

    // shaft
    ctx.beginPath();
    world.forEach((w, i) => {
      const p = this.scene.project(w[0], w[1], 0);
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    const midDepth = this.scene.project(pos[0], pos[1], 0).depth;
    ctx.strokeStyle = "#e2e5ea";
    ctx.lineWidth = Math.max(0.8, 4 * this.scene.pxAt(midDepth));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    // arrowhead triangle at the last point
    const tipLocal = pts[pts.length - 1];
    const hd = headDir,
      perp = [-hd[1], hd[0]];
    const tri: [number, number][] = [
      toWorld(tipLocal[0] + hd[0] * headLen, tipLocal[1] + hd[1] * headLen),
      toWorld(tipLocal[0] + perp[0] * headW, tipLocal[1] + perp[1] * headW),
      toWorld(tipLocal[0] - perp[0] * headW, tipLocal[1] - perp[1] * headW),
    ];
    ctx.beginPath();
    tri.forEach((w, i) => {
      const p = this.scene.project(w[0], w[1], 0);
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = "#e2e5ea";
    ctx.fill();
  }
}
