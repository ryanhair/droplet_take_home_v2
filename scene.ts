// ---------------------------------------------------------------------------
// scene.ts — the foundational Scene service: world geometry + camera/projection.
// Pure (no canvas, no DOM) so components are mockable; ctx flows only through
// render(). Shared geometry constants are exported and imported where needed.
//
// World units; ground is the z=0 plane, +y = north, +x = east, z = up. The
// intersection is centered at the origin.
// ---------------------------------------------------------------------------
import { Approach, type Scene as SceneInterface, type Projected } from "./types";

// --- Scene geometry -------------------------------------------------------
export const LANE = 38; // lane width
export const HALF = 133; // intersection-box half width (= 2 through + right-turn lane)
export const FAR = 540; // how far approaches extend from center
export const TAPER = 336; // halfway point: center lane ends, turn lanes form
export const RAMP_N = 312; // right-turn taper ramp, near end of the diagonal
export const RAMP_F = 360; // right-turn taper ramp, far end of the diagonal

// Lane lateral positions (s, approach side): left-turn / inner / outer / right.
export const LANE_LEFT = 0;
export const LANE_INNER = 38;
export const LANE_OUTER = 76;
export const LANE_RIGHT = 114;

// Signal-mast heights — kept here because the camera fit must know how tall the
// scene's structures reach (see signals.ts for the rest of the mast geometry).
export const POST_TOP_Z = 120; // arm attach height
export const ARCH = 16; // mid-span arch rise
export const POLE_H = POST_TOP_Z + ARCH; // tallest signal point (for view fit)

// --- Approach legs --------------------------------------------------------
// Each leg has an outward axis (center -> road end) and a "side" axis pointing
// toward the approach (right-hand) side. Lane geometry is authored once in
// leg-local (d, s) coords and rotated for every leg: d = distance from center
// along the leg, s = lateral offset (s≈0 = median, +s = approach side).
export const LEGS: Record<Approach, { out: [number, number]; side: [number, number] }> = {
  [Approach.South]: { out: [0, -1], side: [1, 0] },
  [Approach.North]: { out: [0, 1], side: [-1, 0] },
  [Approach.East]: { out: [1, 0], side: [0, 1] },
  [Approach.West]: { out: [-1, 0], side: [0, -1] },
};

// --- Camera ---------------------------------------------------------------
// Pinhole, tilted TILT degrees off straight-down (mostly top-down).
//   cam_x = x
//   cam_y = y·cosβ + z·sinβ        (up on screen)
//   cam_z = D + y·sinβ − z·cosβ    (depth; farther north = deeper = smaller)
const TILT = (32 * Math.PI) / 180;
const SINB = Math.sin(TILT);
const COSB = Math.cos(TILT);
const D = 1500; // camera distance (controls perspective strength)

// Camera world position (see project()) — exported for backface culling.
export const CAM: [number, number, number] = [0, -D * SINB, D * COSB];

function cam(x: number, y: number, z: number) {
  return {
    cx: x,
    cy: y * COSB + z * SINB,
    cz: D + y * SINB - z * COSB,
  };
}

export class Scene implements SceneInterface {
  private W = 0;
  private H = 0;
  private fit = { scale: 1, ox: 0, oy: 0 }; // recomputed on resize to frame the scene

  // Project world -> screen.
  project(x: number, y: number, z: number): Projected {
    const c = cam(x, y, z);
    return {
      x: this.fit.ox + (c.cx / c.cz) * this.fit.scale,
      y: this.fit.oy - (c.cy / c.cz) * this.fit.scale,
      depth: c.cz,
    };
  }

  // pixels-per-world-unit at a given depth (for line widths / sprite sizes)
  pxAt(depth: number): number {
    return this.fit.scale / depth;
  }

  legXY(approach: Approach, d: number, s: number): [number, number] {
    const L = LEGS[approach];
    return [L.out[0] * d + L.side[0] * s, L.out[1] * d + L.side[1] * s];
  }

  setViewport(w: number, h: number): void {
    this.W = w;
    this.H = h;
    this.computeFit();
  }

  // Find a scale + offset so the whole scene (road extents + signal tops) fits.
  private computeFit(): void {
    const pts: [number, number, number][] = [];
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
    const scale = Math.min((this.W - 2 * M) / spanX, (this.H - 2 * M) / spanY);
    this.fit.scale = scale;
    this.fit.ox = (this.W - spanX * scale) / 2 - minX * scale;
    this.fit.oy = (this.H - spanY * scale) / 2 + maxY * scale; // +maxY because screen y is flipped
  }
}
