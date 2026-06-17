// ---------------------------------------------------------------------------
// signals.ts — the Signals component: per-approach mast-arm traffic lights.
// Owns one state per movement per approach, advances a blink clock, and renders
// the posts/arms/heads as true 3-D objects (off-axis heads foreshorten; only the
// camera-facing approach shows lit lamps). A tiny always-on indicator dot on top
// of each head keeps every signal's state readable from above.
//
// Mechanism only (ADR-0001): exposes set() and a read-only stateOf() (SignalView);
// it never reads Cars.
// ---------------------------------------------------------------------------
import {
  Approach,
  Movement,
  SignalState,
  type Component,
  type Scene,
  type SignalView,
} from "./types";
import { LEGS, POST_TOP_Z, ARCH, HALF, CAM } from "./scene";

const APPROACHES = Object.values(Approach);

// --- Mast-arm geometry (authored in leg-local d/s/z) ----------------------
const POST_S = -105; // post foot: far-left corner...
const POST_D = HALF + 8; // ...near side
const ARM_END_S = 142; // arm reaches just past the right-turn lane
const HEAD_DROP = 8,
  HEAD_W = 8,
  HEAD_H = 40;

type HeadKind = "left" | "round";
const HEADS: { s: number; kind: HeadKind }[] = [
  // one head per approach lane
  { s: 0, kind: "left" },
  { s: 38, kind: "round" },
  { s: 76, kind: "round" },
  { s: 114, kind: "round" },
];

// --- Lamp colors ----------------------------------------------------------
type LampColor = "red" | "yellow" | "green";
const LAMP: Record<LampColor, { lit: string; glow: string; dark: string }> = {
  red: { lit: "#ff3b30", glow: "rgba(255,59,48,.6)", dark: "#3a1310" },
  yellow: { lit: "#ffcc00", glow: "rgba(255,204,0,.6)", dark: "#3a3210" },
  green: { lit: "#34c759", glow: "rgba(52,199,89,.6)", dark: "#103a1c" },
};
const OFF = "#1c1c1c";

// which lamp color is lit for a state right now (null = dark)
function litColor(state: SignalState, blinkOn: boolean): LampColor | null {
  if (state === SignalState.Red) return "red";
  if (state === SignalState.Green) return "green";
  if (state === SignalState.Yellow) return "yellow";
  if (state === SignalState.FlashingYellow) return blinkOn ? "yellow" : null;
  return null;
}

// arch profile along the arm
const armZ = (p: number): number => POST_TOP_Z + ARCH * Math.sin(Math.PI * p);

type SignalSet = {
  [Movement.Through]: SignalState;
  [Movement.Left]: SignalState;
};

export class Signals implements Component, SignalView {
  private state: Record<Approach, SignalSet> = {
    [Approach.North]: { through: SignalState.Red, left: SignalState.Red },
    [Approach.South]: { through: SignalState.Red, left: SignalState.Red },
    [Approach.East]: { through: SignalState.Red, left: SignalState.Red },
    [Approach.West]: { through: SignalState.Red, left: SignalState.Red },
  };

  private phase = 0; // blink clock (seconds); blinkOn = (phase % 1) < 0.5
  private blinkOn = true;

  constructor(private scene: Scene) {}

  // --- public mechanism ---------------------------------------------------
  set(approach: Approach, movement: Movement, state: SignalState): void {
    this.state[approach][movement] = state;
  }

  stateOf(approach: Approach, movement: Movement): SignalState {
    return this.state[approach][movement];
  }

  // --- game-loop contract -------------------------------------------------
  update(dt: number): void {
    this.phase += dt;
    this.blinkOn = this.phase % 1 < 0.5;
  }

  render(ctx: CanvasRenderingContext2D): void {
    // draw poles far-to-near so nearer signals overlap farther ones correctly
    const order = [...APPROACHES].sort(
      (p, q) => this.poleDepth(q) - this.poleDepth(p),
    );
    for (const app of order) this.drawSignal(ctx, app);
  }

  private poleDepth(leg: Approach): number {
    const [x, y] = this.scene.legXY(leg, POST_D, POST_S);
    return this.scene.project(x, y, 0).depth;
  }

  // leg-local (d, s, z) -> screen
  private proj3(leg: Approach, d: number, s: number, z: number) {
    const [x, y] = this.scene.legXY(leg, d, s);
    return this.scene.project(x, y, z);
  }

  private strokeSeg(
    ctx: CanvasRenderingContext2D,
    a: { x: number; y: number },
    b: { x: number; y: number },
    color: string,
    w: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  private drawLamp(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    color: LampColor | null,
    lit: boolean,
  ): void {
    if (lit && color) {
      ctx.save();
      ctx.shadowColor = LAMP[color].glow;
      ctx.shadowBlur = r * 1.6;
      ctx.fillStyle = LAMP[color].lit;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.fillStyle = color ? LAMP[color].dark : OFF;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // a left-pointing chevron arrow glyph inside a lamp
  private drawArrowGlyph(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    color: LampColor | null,
    lit: boolean,
  ): void {
    this.drawLamp(ctx, cx, cy, r, color, lit);
    const col = lit && color ? "#1a1400" : "#444";
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = Math.max(1.2, r * 0.32);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const a = r * 0.55;
    ctx.beginPath(); // shaft
    ctx.moveTo(cx + a, cy);
    ctx.lineTo(cx - a * 0.3, cy);
    ctx.stroke();
    ctx.beginPath(); // head
    ctx.moveTo(cx - a, cy);
    ctx.lineTo(cx - a * 0.1, cy - a * 0.7);
    ctx.lineTo(cx - a * 0.1, cy + a * 0.7);
    ctx.closePath();
    ctx.fill();
  }

  // Draw one approach's signal: vertical post + arched mast arm + a head over
  // each approach lane, billboarded so lamps stay readable.
  private drawSignal(ctx: CanvasRenderingContext2D, app: Approach): void {
    const out = LEGS[app].out;
    const sig = this.state[app];
    const blinkOn = this.blinkOn;
    const w0 = Math.max(
      2,
      7 * this.scene.pxAt(this.proj3(app, POST_D, POST_S, POST_TOP_Z).depth),
    );

    // post + arched mast arm spanning the street
    this.strokeSeg(
      ctx,
      this.proj3(app, POST_D, POST_S, 0),
      this.proj3(app, POST_D, POST_S, POST_TOP_Z),
      "#717987",
      w0,
    );
    ctx.beginPath();
    const N = 16;
    for (let i = 0; i <= N; i++) {
      const p = i / N,
        s = POST_S + (ARM_END_S - POST_S) * p;
      const q = this.proj3(app, POST_D, s, armZ(p));
      i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
    }
    ctx.strokeStyle = "#717987";
    ctx.lineWidth = w0 * 0.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    // a head hanging over each approach lane
    for (const h of HEADS) {
      const p = (h.s - POST_S) / (ARM_END_S - POST_S);
      const aZ = armZ(p),
        topZ = aZ - HEAD_DROP,
        midZ = topZ - HEAD_H / 2;

      this.strokeSeg(
        ctx,
        this.proj3(app, POST_D, h.s, aZ),
        this.proj3(app, POST_D, h.s, topZ),
        "#2c3038",
        Math.max(
          1.2,
          3.5 * this.scene.pxAt(this.proj3(app, POST_D, h.s, topZ).depth),
        ),
      );

      // housing as a 3-D quad facing the approach (foreshortens when off-axis)
      const hw = HEAD_W / 2;
      const corners = [
        this.proj3(app, POST_D, h.s - hw, topZ),
        this.proj3(app, POST_D, h.s + hw, topZ),
        this.proj3(app, POST_D, h.s + hw, topZ - HEAD_H),
        this.proj3(app, POST_D, h.s - hw, topZ - HEAD_H),
      ];
      ctx.beginPath();
      corners.forEach((q, i) =>
        i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y),
      );
      ctx.closePath();
      ctx.fillStyle = "#0c0d10";
      ctx.fill();

      // tiny state indicator on top of the bar, directly above this head —
      // always drawn (not facing-culled) so every signal's state is readable
      // from above
      const state = h.kind === "left" ? sig.left : sig.through;
      const ind = this.proj3(app, POST_D, h.s, aZ + 4);
      const ri = Math.max(1.4, 2.4 * this.scene.pxAt(ind.depth));
      if (state === SignalState.FlashingYellow)
        this.drawLamp(ctx, ind.x, ind.y, ri, "yellow", blinkOn);
      // for red/yellow/green the enum value is itself the lamp-color key
      else
        this.drawLamp(
          ctx,
          ind.x,
          ind.y,
          ri,
          state as unknown as LampColor,
          true,
        );

      // only show the head's face lamps when it faces the camera
      const [hx, hy] = this.scene.legXY(app, POST_D, h.s);
      const facing =
        (out[0] * (CAM[0] - hx) + out[1] * (CAM[1] - hy)) /
        Math.hypot(CAM[0] - hx, CAM[1] - hy);
      if (facing <= 0.25) continue;

      const r = Math.max(
        3,
        HEAD_W *
          0.4 *
          this.scene.pxAt(this.proj3(app, POST_D, h.s, midZ).depth),
      );
      const gap = HEAD_H * 0.3;
      const red = this.proj3(app, POST_D, h.s, midZ + gap);
      const yel = this.proj3(app, POST_D, h.s, midZ);
      const grn = this.proj3(app, POST_D, h.s, midZ - gap);
      const lit = litColor(state, blinkOn);
      if (h.kind === "left") {
        this.drawArrowGlyph(ctx, red.x, red.y, r, "red", lit === "red");
        this.drawArrowGlyph(ctx, yel.x, yel.y, r, "yellow", lit === "yellow");
        this.drawArrowGlyph(ctx, grn.x, grn.y, r, "green", lit === "green");
      } else {
        this.drawLamp(ctx, red.x, red.y, r, "red", lit === "red");
        this.drawLamp(ctx, yel.x, yel.y, r, "yellow", lit === "yellow");
        this.drawLamp(ctx, grn.x, grn.y, r, "green", lit === "green");
      }
    }
  }
}
