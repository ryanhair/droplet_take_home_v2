"use strict";

// ---------------------------------------------------------------------------
// Scene geometry (world units; ground is z=0 plane, +y = north, +x = east)
// ---------------------------------------------------------------------------
const LANE = 38; // lane width
const HALF = 133; // intersection-box half width (= 2 through + right-turn lane)
const FAR = 540; // how far approaches extend from center
const TAPER = 336; // halfway point: center lane ends, turn lanes form
const RAMP_N = 312,
  RAMP_F = 360; // right-turn taper ramp (near / far end of the diagonal)

// Mast-arm signals: a post on the driver's left, an arched arm across the
// street, heads hanging over each approach lane (authored in leg-local d/s/z).
const POST_S = -105,
  POST_D = HALF + 8; // post foot: far-left corner, near side
const POST_TOP_Z = 120,
  ARCH = 16; // arm attach height + mid-span arch rise
const ARM_END_S = 142; // arm reaches just past the right-turn lane
const HEAD_DROP = 8,
  HEAD_W = 8,
  HEAD_H = 40;
const HEADS = [
  // one head per approach lane
  { s: 0, kind: "left" },
  { s: 38, kind: "round" },
  { s: 76, kind: "round" },
  { s: 114, kind: "round" },
];
const POLE_H = POST_TOP_Z + ARCH; // tallest signal point (for view fit)

// ---------------------------------------------------------------------------
// Camera: pinhole, tilted `TILT` degrees off straight-down (mostly top-down).
//   cam_x = x
//   cam_y = y·cosβ + z·sinβ        (up on screen)
//   cam_z = D + y·sinβ − z·cosβ    (depth; farther north = deeper = smaller)
// ---------------------------------------------------------------------------
const TILT = (32 * Math.PI) / 180;
const SINB = Math.sin(TILT),
  COSB = Math.cos(TILT);
const D = 1500; // camera distance (controls perspective strength)

let fit = { scale: 1, ox: 0, oy: 0 }; // recomputed on resize to frame the scene

function cam(x, y, z) {
  return {
    cx: x,
    cy: y * COSB + z * SINB,
    cz: D + y * SINB - z * COSB,
  };
}
// Project world -> screen. Returns {x, y, depth}.
function project(x, y, z) {
  const c = cam(x, y, z);
  return {
    x: fit.ox + (c.cx / c.cz) * fit.scale,
    y: fit.oy - (c.cy / c.cz) * fit.scale,
    depth: c.cz,
  };
}
// pixels-per-world-unit at a given depth (for line widths / sprite sizes)
const pxAt = (depth) => fit.scale / depth;

// ---------------------------------------------------------------------------
// Canvas setup + fit-to-view
// ---------------------------------------------------------------------------
const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
let W = 0,
  H = 0;

function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  W = r.width;
  H = r.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  computeFit();
}

// Find a scale + offset so the whole scene (road extents + signal tops) fits.
function computeFit() {
  const pts = [];
  const e = FAR;
  // ground extent: road ends + intersection corners (z = 0)
  for (const x of [-e, e, -HALF, HALF])
    for (const y of [-e, e, -HALF, HALF]) pts.push([x, y, 0]);
  // tall signal structures only exist near the intersection
  for (const x of [-HALF, HALF])
    for (const y of [-HALF, HALF]) pts.push([x, y, POLE_H]);

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const [x, y, z] of pts) {
    const c = cam(x, y, z);
    const nx = c.cx / c.cz,
      ny = c.cy / c.cz;
    if (nx < minX) minX = nx;
    if (nx > maxX) maxX = nx;
    if (ny < minY) minY = ny;
    if (ny > maxY) maxY = ny;
  }
  const M = 40; // margin px
  const spanX = maxX - minX,
    spanY = maxY - minY;
  const scale = Math.min((W - 2 * M) / spanX, (H - 2 * M) / spanY);
  fit.scale = scale;
  fit.ox = (W - spanX * scale) / 2 - minX * scale;
  fit.oy = (H - spanY * scale) / 2 + maxY * scale; // +maxY because screen y is flipped
}

// ---------------------------------------------------------------------------
// Drawing primitives
// ---------------------------------------------------------------------------
function fillQuad(corners, color) {
  ctx.beginPath();
  corners.forEach(([x, y], i) => {
    const p = project(x, y, 0);
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

// Draw a lane-marking arrow on the ground at world `pos`, traveling along `u`.
// type: "left" | "straight" | "right".  v = left direction (u rotated +90°).
function arrow(pos, u, type) {
  const v = [-u[1], u[0]]; // 90° CCW = driver's left
  // centerline in (forward, left) local coords. Kept compact so the arrow
  // (bend + head) stays well inside the half-lane (19 world units).
  let pts, headDir;
  const headLen = 7,
    headW = 5;
  if (type === "straight") {
    pts = [
      [-16, 0],
      [10, 0],
    ];
    headDir = [1, 0];
  } else if (type === "left") {
    pts = [
      [-16, 0],
      [3, 0],
      [3, 8],
    ];
    headDir = [0, 1];
  } else {
    pts = [
      [-16, 0],
      [3, 0],
      [3, -8],
    ];
    headDir = [0, -1];
  }

  const toWorld = (f, l) => [
    pos[0] + u[0] * f + v[0] * l,
    pos[1] + u[1] * f + v[1] * l,
  ];
  const world = pts.map(([f, l]) => toWorld(f, l));

  // shaft
  ctx.beginPath();
  world.forEach((w, i) => {
    const p = project(w[0], w[1], 0);
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
  });
  const midDepth = project(pos[0], pos[1], 0).depth;
  ctx.strokeStyle = "#e2e5ea";
  ctx.lineWidth = Math.max(0.8, 4 * pxAt(midDepth));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();

  // arrowhead triangle at the last point
  const tipLocal = pts[pts.length - 1];
  const hd = headDir,
    perp = [-hd[1], hd[0]];
  const tri = [
    toWorld(tipLocal[0] + hd[0] * headLen, tipLocal[1] + hd[1] * headLen),
    toWorld(tipLocal[0] + perp[0] * headW, tipLocal[1] + perp[1] * headW),
    toWorld(tipLocal[0] - perp[0] * headW, tipLocal[1] - perp[1] * headW),
  ];
  ctx.beginPath();
  tri.forEach((w, i) => {
    const p = project(w[0], w[1], 0);
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fillStyle = "#e2e5ea";
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Approach legs.  Each leg has an outward axis (center -> road end) and a
// "side" axis pointing toward the approach (right-hand) side.  All lane
// geometry is authored ONCE in leg-local (d, s) coords and drawn for every
// leg:  d = distance from center along the leg, s = lateral offset
// (s ≈ 0 is the median, +s = approach side, -s = departing side).
// ---------------------------------------------------------------------------
const LEGS = {
  south: { out: [0, -1], side: [1, 0] },
  north: { out: [0, 1], side: [-1, 0] },
  east: { out: [1, 0], side: [0, 1] },
  west: { out: [-1, 0], side: [0, -1] },
};
const legXY = (leg, d, s) => {
  const L = LEGS[leg];
  return [L.out[0] * d + L.side[0] * s, L.out[1] * d + L.side[1] * s];
};
const polePos = (leg) => legXY(leg, POST_D, POST_S); // signal post foot (for depth sort)
const travelDir = (leg) => [-LEGS[leg].out[0], -LEGS[leg].out[1]]; // toward the intersection

// Lane markings (authored in (d, s); drawn for all four legs).
const DASH_W = [20, 18],
  DASH_Y = [16, 15];
const WHITE = "#e6e9ee",
  LANE_WHITE = "#d7dbe0",
  YELLOW = "#e9c000";

// Lead-in line where the shared center lane ends: an S-curve that starts at
// the right edge of the shared lane (s=+19) going straight, eases into ~45°
// as it crosses left toward the intersection, then eases back to straight at
// the median (s=-19, now the left-turn side).  smoothstep -> zero slope at the
// ends, steepest in the middle; L is tuned so that middle slope is exactly 45°
// (lateral span 38 over L=57 => max |ds/dd| = 1).
const LEADIN = (() => {
  const L = 57,
    pts = [];
  for (let i = 0; i <= 16; i++) {
    const p = i / 16,
      ease = 3 * p * p - 2 * p * p * p;
    pts.push([TAPER - L * p, 19 - 38 * ease]);
  }
  return pts;
})();

const MARKINGS = [
  // --- departing side: 2 through lanes (no turn lanes) ---
  {
    pts: [
      [HALF, -95],
      [FAR, -95],
    ],
    c: WHITE,
    w: 3,
  }, // outer edge
  {
    pts: [
      [HALF, -57],
      [FAR, -57],
    ],
    c: LANE_WHITE,
    w: 3,
    dash: DASH_W,
  }, // lane divider
  // --- shared center turn lane (far half): solid yellow outside, dashed inside ---
  {
    pts: [
      [TAPER, -19],
      [FAR, -19],
    ],
    c: YELLOW,
    w: 3,
  },
  {
    pts: [
      [TAPER, -13],
      [FAR, -13],
    ],
    c: YELLOW,
    w: 2.4,
    dash: DASH_Y,
  },
  {
    pts: [
      [TAPER, 13],
      [FAR, 13],
    ],
    c: YELLOW,
    w: 2.4,
    dash: DASH_Y,
  },
  {
    pts: [
      [TAPER, 19],
      [FAR, 19],
    ],
    c: YELLOW,
    w: 3,
  },
  // --- near half: center lane has ended -> double-yellow median ---
  {
    pts: [
      [HALF, -21],
      [TAPER, -21],
    ],
    c: YELLOW,
    w: 2.6,
  },
  {
    pts: [
      [HALF, -17],
      [TAPER, -17],
    ],
    c: YELLOW,
    w: 2.6,
  },
  // --- approach: divider between the two through lanes (full length) ---
  {
    pts: [
      [HALF, 57],
      [FAR, 57],
    ],
    c: LANE_WHITE,
    w: 3,
    dash: DASH_W,
  },
  // --- near half: left-turn lane splits off the inner lane ---
  {
    pts: [
      [HALF, 19],
      [TAPER, 19],
    ],
    c: LANE_WHITE,
    w: 3,
    dash: DASH_W,
  },
  // --- lead-in line: shared lane's right edge sweeps left to the median ---
  { pts: LEADIN, c: YELLOW, w: 3 },
  // --- east edge: tapers outward near the intersection to add the right-turn lane ---
  {
    pts: [
      [HALF, 133],
      [RAMP_N, 133],
      [RAMP_F, 95],
      [FAR, 95],
    ],
    c: WHITE,
    w: 3,
  },
  // --- near half: right-turn lane divider ---
  {
    pts: [
      [HALF, 95],
      [RAMP_N, 95],
    ],
    c: LANE_WHITE,
    w: 3,
    dash: DASH_W,
  },
  // --- stop line across the four approach lanes ---
  {
    pts: [
      [HALF, -19],
      [HALF, 133],
    ],
    c: "#f2f2f2",
    w: 7,
  },
];

// Lane arrows near the stop line: left | through | through | right.
const ARROWS = [
  { s: 0, t: "left" },
  { s: 38, t: "straight" },
  { s: 76, t: "straight" },
  { s: 114, t: "right" },
];
const ARROW_D = 182;

// Pavement outline: departing side + approach side + the right-turn bulge.
const PAVE = [
  [HALF, -95],
  [FAR, -95],
  [FAR, 95],
  [RAMP_F, 95],
  [RAMP_N, 133],
  [HALF, 133],
];

// ---------------------------------------------------------------------------
// Signal state + drawing
// ---------------------------------------------------------------------------
const STATES = ["red", "yellow", "green", "flashing-yellow"];
const signals = {
  north: { through: "green", left: "red" },
  south: { through: "green", left: "red" },
  east: { through: "red", left: "red" },
  west: { through: "red", left: "red" },
};

const LAMP = {
  red: { lit: "#ff3b30", glow: "rgba(255,59,48,.6)", dark: "#3a1310" },
  yellow: {
    lit: "#ffcc00",
    glow: "rgba(255,204,0,.6)",
    dark: "#3a3210",
  },
  green: {
    lit: "#34c759",
    glow: "rgba(52,199,89,.6)",
    dark: "#103a1c",
  },
};
const OFF = "#1c1c1c";

// which lamp colour is lit for a state right now
function litColor(state, blinkOn) {
  if (state === "red") return "red";
  if (state === "green") return "green";
  if (state === "yellow") return "yellow";
  if (state === "flashing-yellow") return blinkOn ? "yellow" : null;
  return null;
}

function drawLamp(cx, cy, r, color, lit) {
  if (lit && color) {
    ctx.save();
    ctx.shadowColor = LAMP[color].glow;
    ctx.shadowBlur = r * 1.6;
    ctx.fillStyle = LAMP[color].lit;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return color;
  }
  ctx.fillStyle = color ? LAMP[color].dark : OFF;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  return null;
}

// a left-pointing chevron arrow glyph inside a lamp
function drawArrowGlyph(cx, cy, r, color, lit, u) {
  drawLamp(cx, cy, r, color, lit);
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

// Draw one approach's signal: vertical pole + a through head and a left head,
// billboarded (screen-aligned) at the projected pole top so lamps stay readable.
// leg-local (d, s, z) -> screen, and a short segment stroke.
const proj3 = (leg, d, s, z) => {
  const [x, y] = legXY(leg, d, s);
  return project(x, y, z);
};
function strokeSeg(a, b, color, w) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.stroke();
}
const CAM = [0, -D * SINB, D * COSB]; // camera world position (see project())
const armZ = (p) => POST_TOP_Z + ARCH * Math.sin(Math.PI * p); // arch profile along the arm

function drawSignal(app, blinkOn) {
  const out = LEGS[app].out;
  const sig = signals[app];
  const w0 = Math.max(
    2,
    7 * pxAt(proj3(app, POST_D, POST_S, POST_TOP_Z).depth),
  );

  // post + arched mast arm spanning the street
  strokeSeg(
    proj3(app, POST_D, POST_S, 0),
    proj3(app, POST_D, POST_S, POST_TOP_Z),
    "#717987",
    w0,
  );
  ctx.beginPath();
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const p = i / N,
      s = POST_S + (ARM_END_S - POST_S) * p;
    const q = proj3(app, POST_D, s, armZ(p));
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

    strokeSeg(
      proj3(app, POST_D, h.s, aZ),
      proj3(app, POST_D, h.s, topZ),
      "#2c3038",
      Math.max(1.2, 3.5 * pxAt(proj3(app, POST_D, h.s, topZ).depth)),
    );

    // housing as a 3-D quad facing the approach (foreshortens when off-axis)
    const hw = HEAD_W / 2;
    const corners = [
      proj3(app, POST_D, h.s - hw, topZ),
      proj3(app, POST_D, h.s + hw, topZ),
      proj3(app, POST_D, h.s + hw, topZ - HEAD_H),
      proj3(app, POST_D, h.s - hw, topZ - HEAD_H),
    ];
    ctx.beginPath();
    corners.forEach((q, i) =>
      i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y),
    );
    ctx.closePath();
    ctx.fillStyle = "#0c0d10";
    ctx.fill();

    // tiny state indicator on top of the bar, directly above this head — always
    // drawn (not facing-culled) so every signal's state is readable from above
    const state = h.kind === "left" ? sig.left : sig.through;
    const ind = proj3(app, POST_D, h.s, aZ + 4);
    const ri = Math.max(1.4, 2.4 * pxAt(ind.depth));
    if (state === "flashing-yellow")
      drawLamp(ind.x, ind.y, ri, "yellow", blinkOn);
    else drawLamp(ind.x, ind.y, ri, state, true);

    // only show the head's face lamps when it faces the camera
    const [hx, hy] = legXY(app, POST_D, h.s);
    const facing =
      (out[0] * (CAM[0] - hx) + out[1] * (CAM[1] - hy)) /
      Math.hypot(CAM[0] - hx, CAM[1] - hy);
    if (facing <= 0.25) continue;

    const r = Math.max(
      3,
      HEAD_W * 0.4 * pxAt(proj3(app, POST_D, h.s, midZ).depth),
    );
    const gap = HEAD_H * 0.3;
    const red = proj3(app, POST_D, h.s, midZ + gap);
    const yel = proj3(app, POST_D, h.s, midZ);
    const grn = proj3(app, POST_D, h.s, midZ - gap);
    const lit = litColor(state, blinkOn);
    if (h.kind === "left") {
      drawArrowGlyph(red.x, red.y, r, "red", lit === "red", out);
      drawArrowGlyph(yel.x, yel.y, r, "yellow", lit === "yellow", out);
      drawArrowGlyph(grn.x, grn.y, r, "green", lit === "green", out);
    } else {
      drawLamp(red.x, red.y, r, "red", lit === "red");
      drawLamp(yel.x, yel.y, r, "yellow", lit === "yellow");
      drawLamp(grn.x, grn.y, r, "green", lit === "green");
    }
  }
}

// ---------------------------------------------------------------------------
// Full render
// ---------------------------------------------------------------------------
function drawGround() {
  // grass
  ctx.fillStyle = "#33502f";
  ctx.fillRect(0, 0, W, H);

  // intersection box
  fillQuad(
    [
      [-HALF, -HALF],
      [HALF, -HALF],
      [HALF, HALF],
      [-HALF, HALF],
    ],
    "#393d44",
  );

  // four approach legs (each a tapered pavement polygon)
  for (const leg in LEGS) {
    ctx.beginPath();
    PAVE.forEach(([d, s], i) => {
      const [wx, wy] = legXY(leg, d, s);
      const p = project(wx, wy, 0);
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = "#393d44";
    ctx.fill();
  }
}

// Draw a polyline authored in leg-local (d, s) coords.
function legLine(leg, pts, color, worldWidth, dash) {
  let depthSum = 0;
  ctx.beginPath();
  pts.forEach(([d, s], i) => {
    const [wx, wy] = legXY(leg, d, s);
    const p = project(wx, wy, 0);
    depthSum += p.depth;
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.6, worldWidth * pxAt(depthSum / pts.length));
  ctx.setLineDash(dash || []);
  ctx.lineCap = dash ? "butt" : "round";
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawMarkings() {
  for (const leg in LEGS) {
    for (const m of MARKINGS) legLine(leg, m.pts, m.c, m.w, m.dash);
    const u = travelDir(leg);
    for (const a of ARROWS) arrow(legXY(leg, ARROW_D, a.s), u, a.t);
  }
}

// ---------------------------------------------------------------------------
// Vehicles: a reusable pool of cars that travel straight through on the two
// through lanes of each approach. No physics or collisions yet — this just
// establishes traffic moving along the roads.
// ---------------------------------------------------------------------------
const CAR_LEN = 30,
  CAR_WID = 16,
  CAR_SPEED = 140, // world units / second
  CAR_Z = 9; // lifted slightly off the road so it reads as a car

// colour -> probability of occurrence
const CAR_COLORS = [
  { c: "#e9ebef", w: 0.35 }, // white
  { c: "#16181d", w: 0.15 }, // black
  { c: "#d23b30", w: 0.1 }, // red
  { c: "#2f9e44", w: 0.1 }, // green
  { c: "#3b74d2", w: 0.1 }, // blue
  { c: "#9aa3af", w: 0.15 }, // silver
  { c: "#e6c020", w: 0.05 }, // yellow
];
function pickColor() {
  let r = Math.random();
  for (const k of CAR_COLORS) if ((r -= k.w) <= 0) return k.c;
  return CAR_COLORS[0].c;
}

// Object pool: reuse retired cars; grow only when all are in use.
const carPool = [];
function acquireCar() {
  for (const c of carPool) if (!c.active) return c;
  const c = { active: false, x: 0, y: 0, vx: 0, vy: 0, color: "#fff" };
  carPool.push(c);
  return c;
}

// Per-approach probability that a car in the inner ("left") through lane pulls
// into the left-turn lane, and that a car in the outer ("right") through lane
// pulls into the right-turn lane. Both configurable via the API.
const leftTurnChance = { north: 0.2, south: 0.2, east: 0.2, west: 0.2 };
const rightTurnChance = { north: 0.2, south: 0.2, east: 0.2, west: 0.2 };

// The two through lanes line up across the intersection (world x=±38/±76,
// y=±38/±76), so each car follows a straight world-space line. `base` is
// the lateral coordinate (x for N/S, y for E/W); `inner` marks the left of
// the two through lanes — the one that may merge into the left-turn lane.
// `approach` matches the signal naming (the leg the traffic faces).
const STREAMS = [
  {
    x: 38,
    y: -FAR,
    vx: 0,
    vy: CAR_SPEED,
    approach: "south",
    inner: true,
    axis: "x",
    base: 38,
  }, // northbound
  {
    x: 76,
    y: -FAR,
    vx: 0,
    vy: CAR_SPEED,
    approach: "south",
    inner: false,
    axis: "x",
    base: 76,
  },
  {
    x: -38,
    y: FAR,
    vx: 0,
    vy: -CAR_SPEED,
    approach: "north",
    inner: true,
    axis: "x",
    base: -38,
  }, // southbound
  {
    x: -76,
    y: FAR,
    vx: 0,
    vy: -CAR_SPEED,
    approach: "north",
    inner: false,
    axis: "x",
    base: -76,
  },
  {
    x: -FAR,
    y: -38,
    vx: CAR_SPEED,
    vy: 0,
    approach: "west",
    inner: true,
    axis: "y",
    base: -38,
  }, // eastbound
  {
    x: -FAR,
    y: -76,
    vx: CAR_SPEED,
    vy: 0,
    approach: "west",
    inner: false,
    axis: "y",
    base: -76,
  },
  {
    x: FAR,
    y: 38,
    vx: -CAR_SPEED,
    vy: 0,
    approach: "east",
    inner: true,
    axis: "y",
    base: 38,
  }, // westbound
  {
    x: FAR,
    y: 76,
    vx: -CAR_SPEED,
    vy: 0,
    approach: "east",
    inner: false,
    axis: "y",
    base: 76,
  },
];
const spawnTimers = STREAMS.map(() => Math.random() * 2);

// Lateral position of a merging car: holds `from` until LC_START, then
// smoothly slides to `to` (its turn lane) by LC_END, before the stop line.
const LC_START = 300,
  LC_END = 160;
function laneChangeLat(d, from, to) {
  if (d >= LC_START) return from;
  if (d <= LC_END) return to;
  const t = (LC_START - d) / (LC_START - LC_END);
  return from + (to - from) * (t * t * (3 - 2 * t)); // smoothstep
}

// Turns: after merging into its turn lane, a car follows a 90° arc onto the
// cross street. One config per approach per direction (rotations of the same
// quarter circle): arc centre (cx,cy), radius r, signed angular speed w,
// start/end angle t0/t1, distance-ahead-of-centre dA to begin the arc, and
// the exit velocity (evx,evy).
const HP = Math.PI / 2;

// Left: inner through lane -> centre, a wide CCW arc onto the inner lane of
// the cross street.
const LT_R = 100,
  LT_DA = LT_R - 38, // 62: inner-lane offset arithmetic
  LT_W = CAR_SPEED / LT_R;
const LEFT_TURNS = {
  south: { cx: -LT_R, cy: -LT_DA, r: LT_R, w: LT_W, t0: 0, t1: HP, dA: LT_DA, evx: -CAR_SPEED, evy: 0 },
  north: { cx: LT_R, cy: LT_DA, r: LT_R, w: LT_W, t0: 2 * HP, t1: 3 * HP, dA: LT_DA, evx: CAR_SPEED, evy: 0 },
  west: { cx: -LT_DA, cy: LT_R, r: LT_R, w: LT_W, t0: 3 * HP, t1: 4 * HP, dA: LT_DA, evx: 0, evy: CAR_SPEED },
  east: { cx: LT_DA, cy: -LT_R, r: LT_R, w: LT_W, t0: HP, t1: 2 * HP, dA: LT_DA, evx: 0, evy: -CAR_SPEED },
};

// Right: outer through lane -> right-turn lane (lateral ±RT_LANE), a tight CW
// arc (negative w) onto the outer lane of the cross street. RC/RD are the arc
// centre offsets along the entry/exit axes.
const RT_R = 40,
  RT_LANE = 114, // right-turn-lane lateral position
  RT_OFF = 76, // exit-lane offset from the road centre
  RT_DA = RT_OFF + RT_R, // 116
  RT_W = -CAR_SPEED / RT_R;
const RC = RT_LANE + RT_R, // 154
  RD = RT_OFF + RT_R; // 116
const RIGHT_TURNS = {
  south: { cx: RC, cy: -RD, r: RT_R, w: RT_W, t0: 2 * HP, t1: HP, dA: RT_DA, evx: CAR_SPEED, evy: 0 },
  north: { cx: -RC, cy: RD, r: RT_R, w: RT_W, t0: 0, t1: -HP, dA: RT_DA, evx: -CAR_SPEED, evy: 0 },
  east: { cx: RD, cy: RC, r: RT_R, w: RT_W, t0: -HP, t1: -2 * HP, dA: RT_DA, evx: 0, evy: CAR_SPEED },
  west: { cx: -RD, cy: -RC, r: RT_R, w: RT_W, t0: HP, t1: 0, dA: RT_DA, evx: 0, evy: -CAR_SPEED },
};

function updateCars(dt) {
  for (let i = 0; i < STREAMS.length; i++) {
    spawnTimers[i] -= dt;
    if (spawnTimers[i] <= 0) {
      const s = STREAMS[i],
        car = acquireCar();
      car.active = true;
      car.x = s.x;
      car.y = s.y;
      car.vx = s.vx;
      car.vy = s.vy;
      car.hx = s.vx;
      car.hy = s.vy;
      car.axis = s.axis;
      car.base = s.base;
      car.color = pickColor();
      // inner lane may turn left (merge to centre); outer lane may turn right
      // (merge to the right-turn lane). Mutually exclusive by lane.
      let cfg = null,
        toLat = 0;
      if (s.inner && Math.random() < leftTurnChance[s.approach]) {
        cfg = LEFT_TURNS[s.approach];
        toLat = 0;
      } else if (!s.inner && Math.random() < rightTurnChance[s.approach]) {
        cfg = RIGHT_TURNS[s.approach];
        toLat = Math.sign(s.base) * RT_LANE;
      }
      car.turning = !!cfg;
      car.cfg = cfg;
      car.fromLat = s.base;
      car.toLat = toLat;
      car.phase = 0; // 0 = approach/merge, 1 = arc, 2 = exit
      spawnTimers[i] = 1.4 + Math.random() * 1.8;
    }
  }
  const lim = FAR + CAR_LEN;
  for (const c of carPool) {
    if (!c.active) continue;
    const px = c.x,
      py = c.y;
    if (!c.turning) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
    } else if (c.phase === 0) {
      // straight toward the centre, merging into the turn lane
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      const sp = Math.hypot(c.vx, c.vy) || 1;
      const d = -(c.x * c.vx + c.y * c.vy) / sp; // distance ahead of centre
      if (c.axis === "x") c.x = laneChangeLat(d, c.fromLat, c.toLat);
      else c.y = laneChangeLat(d, c.fromLat, c.toLat);
      if (d <= c.cfg.dA) {
        c.phase = 1;
        c.theta = c.cfg.t0;
      }
    } else if (c.phase === 1) {
      // sweep the 90° arc onto the cross street (w<0 for a right/CW turn)
      c.theta += c.cfg.w * dt;
      const done = c.cfg.w > 0 ? c.theta >= c.cfg.t1 : c.theta <= c.cfg.t1;
      if (done) {
        c.theta = c.cfg.t1;
        c.vx = c.cfg.evx;
        c.vy = c.cfg.evy;
        c.phase = 2;
      }
      c.x = c.cfg.cx + c.cfg.r * Math.cos(c.theta);
      c.y = c.cfg.cy + c.cfg.r * Math.sin(c.theta);
    } else {
      // straight out along the cross street
      c.x += c.vx * dt;
      c.y += c.vy * dt;
    }
    c.hx = c.x - px; // heading from real motion (angles through the turn)
    c.hy = c.y - py;
    if (c.x < -lim || c.x > lim || c.y < -lim || c.y > lim) c.active = false; // retire -> back to the pool
  }
}

function drawCars() {
  for (const c of carPool) {
    if (!c.active) continue;
    let hx = c.hx,
      hy = c.hy,
      m = Math.hypot(hx, hy);
    if (m < 1e-4) {
      hx = c.vx;
      hy = c.vy;
      m = Math.hypot(hx, hy) || 1;
    }
    const ax = hx / m,
      ay = hy / m, // unit vector along travel
      px = -ay,
      py = ax, // perpendicular (across)
      hl = CAR_LEN / 2,
      hw = CAR_WID / 2;
    const corners = [
      [c.x + ax * hl + px * hw, c.y + ay * hl + py * hw],
      [c.x + ax * hl - px * hw, c.y + ay * hl - py * hw],
      [c.x - ax * hl - px * hw, c.y - ay * hl - py * hw],
      [c.x - ax * hl + px * hw, c.y - ay * hl + py * hw],
    ];
    ctx.beginPath();
    corners.forEach(([x, y], i) => {
      const p = project(x, y, CAR_Z);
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

// ---------------------------------------------------------------------------
// Game loop
// ---------------------------------------------------------------------------
let lastFrame = performance.now();
function render(now) {
  now = now || performance.now();
  const dt = Math.min(0.05, (now - lastFrame) / 1000); // clamp big gaps
  lastFrame = now;
  const blinkOn = now % 1000 < 500;

  ctx.clearRect(0, 0, W, H);
  drawGround();
  drawMarkings();

  updateCars(dt);
  drawCars();

  // draw poles far-to-near so nearer signals overlap farther ones correctly
  const order = Object.keys(signals).sort(
    (p, q) => project(...polePos(q), 0).depth - project(...polePos(p), 0).depth,
  );
  for (const app of order) drawSignal(app, blinkOn);

  requestAnimationFrame(render);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
function assertApproach(a) {
  if (!signals[a])
    throw new Error(`unknown approach "${a}" (north|south|east|west)`);
}
function assertState(s) {
  if (!STATES.includes(s))
    throw new Error(`unknown state "${s}" (${STATES.join("|")})`);
}
function assertChance(c) {
  if (typeof c !== "number" || c < 0 || c > 1)
    throw new Error(`chance must be a number in [0, 1], got ${c}`);
}

const api = {
  setSignal(approach, group, state) {
    assertApproach(approach);
    assertState(state);
    if (group !== "through" && group !== "left")
      throw new Error(`unknown group "${group}" (through|left)`);
    signals[approach][group] = state;
    return api;
  },
  setLeftTurnChance(approach, chance) {
    assertApproach(approach);
    assertChance(chance);
    leftTurnChance[approach] = chance;
    return api;
  },
  setRightTurnChance(approach, chance) {
    assertApproach(approach);
    assertChance(chance);
    rightTurnChance[approach] = chance;
    return api;
  },
};
window.intersection = api;

window.addEventListener("resize", resize);
resize();
requestAnimationFrame(render);
