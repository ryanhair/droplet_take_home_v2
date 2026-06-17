// ---------------------------------------------------------------------------
// intersection.ts — composition root + bootstrap + public facade.
//
// Owns the ordered set of components and the game loop, and exposes the public
// API as window.intersection. The render order is Roads → Cars → Signals
// (component order = draw/layer order; the overhead signal arms draw last).
// ---------------------------------------------------------------------------
import {
  Approach,
  Movement,
  SignalState,
  TurnDirection,
  type Component,
  type IntersectionApi,
} from "./types";
import { Scene } from "./scene";
import { Roads } from "./roads";
import { Signals } from "./signals";
import { Cars } from "./cars";
import { buildTrafficController } from "./traffic_controller";

// ---------------------------------------------------------------------------
// Simulation: drives every component through the update/render contract and
// surfaces the public API. There is exactly one.
// ---------------------------------------------------------------------------
class Simulation implements IntersectionApi {
  private components: Component[];

  constructor(
    private signals: Signals,
    private cars: Cars,
    components: Component[],
  ) {
    this.components = components;
  }

  // two-pass frame: advance all, then draw all (in component/layer order)
  frame(dt: number, ctx: CanvasRenderingContext2D): void {
    for (const c of this.components) c.update(dt);
    for (const c of this.components) c.render(ctx);
  }

  // --- public facade (delegates to components) ----------------------------
  setSignal(approach: Approach, movement: Movement, state: SignalState): void {
    this.signals.set(approach, movement, state);
  }

  setTurnChance(
    approach: Approach,
    direction: TurnDirection,
    chance: number,
  ): void {
    this.cars.setTurnChance(approach, direction, chance);
  }

  demand(approach: Approach, movement: Movement): boolean {
    return this.cars.demand(approach, movement);
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
const canvas = document.getElementById("c") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

const scene = new Scene();
const roads = new Roads(scene);
const signals = new Signals(scene);
const cars = new Cars(scene, signals);

// render order: Roads → Cars → Signals
const sim = new Simulation(signals, cars, [roads, cars, signals]);
const trafficController = buildTrafficController(sim);

function resize(): void {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  scene.setViewport(r.width, r.height);
}

let lastFrame = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, (now - lastFrame) / 1000); // clamp big gaps
  lastFrame = now;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  sim.frame(dt, ctx);
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------------------
// Control panel: toggle the signal program on/off. The controller boots into
// its running cycle, so the switch starts "on".
// ---------------------------------------------------------------------------
function setupControls(
  controller: ReturnType<typeof buildTrafficController>,
): void {
  const toggle = document.getElementById("lights-toggle");
  const sub = document.getElementById("lights-sub");
  if (!toggle || !sub) return;
  let enabled = true;
  toggle.addEventListener("click", () => {
    enabled = !enabled;
    toggle.classList.toggle("on", enabled);
    toggle.setAttribute("aria-checked", String(enabled));
    sub.textContent = enabled ? "Running" : "Off";
    if (enabled) controller.enable();
    else controller.disable();
  });
}

setupControls(trafficController);
window.addEventListener("resize", resize);
resize();
requestAnimationFrame(loop);
