// ---------------------------------------------------------------------------
// cars.js — the vehicle simulation: a reusable pool of cars that spawn on each
// approach, travel the two through lanes, and may turn left or right through
// the intersection. No physics or collisions yet.
//
// Loaded AFTER intersection.js, which provides the world geometry (FAR), the
// camera (project), and the canvas context (ctx). The render loop in
// intersection.js calls updateCars(dt) then drawCars() each frame, and the
// public API there mutates leftTurnChance / rightTurnChance.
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
