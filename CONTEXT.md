# Traffic Intersection

A canvas simulation of a single four-way signalized intersection, rendered in an
oblique top-down view. The simulation models the road, the traffic signals, and
the vehicles moving through it; an external controller drives the signals.

## Language

### Architecture

**Simulation**:
The root of the system. Owns the ordered set of components and the game loop,
and exposes the public API. There is exactly one.
_Avoid_: app, engine, world.

**Component**:
A part of the simulation that signs a common contract: it can `update` (advance
its state by an elapsed time) and `render` (draw itself). The Simulation drives
every component through this contract.
_Avoid_: module, system, entity.

**Scene**:
The foundational service components draw against: world geometry and the camera
/ projection. Pure (no canvas or DOM) so it can be mocked in tests. Injected into
each component. The drawing surface (`ctx`) is not part of it — that is passed to
`render`.
_Avoid_: stage, viewport, world.

**Controller**:
An external consumer (lives in `traffic_controller`) that owns signal-timing
policy: it reads demand and sets signal state through the public API. Not part of
the Simulation; it is a client of it.
_Avoid_: driver, manager.

**Demand**:
Whether a Car is waiting at the stop line for a given approach + movement —
i.e. the "sensor" reading. Produced by Cars, surfaced on the public API, and
consumed by the Controller (never by Signals).
_Avoid_: sensor, call, detection.

### Domain

**Approach**:
One of the four directions traffic arrives from, named for the leg the traffic
faces — e.g. the `south` approach is southbound-facing traffic travelling north.
Matches the naming of the public API.

**Leg**:
One of the four road arms radiating from the intersection. Geometry is authored
once per leg and rotated to the other three.

**Through lane**:
A lane that crosses straight through the intersection. Each approach has two.
The inner one is nearest the median; the outer one is nearest the right curb.

**Left-turn lane / Right-turn lane**:
Dedicated turn lanes that form near the intersection — the left-turn lane against
the median, the right-turn lane added at the outer edge.

**Center turn lane**:
The shared two-way left-turn lane down the middle of a road, far from the
intersection, where the median has not yet split into dedicated turn lanes.

**Signal**:
The mast-arm traffic light for one approach. Has one state per movement, each
one of: red, yellow, green, flashing-yellow.

**Movement**:
A signalized flow through the intersection for an approach: `through` or `left`.
A Signal holds one state per movement.
_Avoid_: group, phase.

**Turn direction**:
Which way a Car turns out of its approach: `left` or `right` (or straight, i.e.
no turn). Each approach has a per-direction turn probability.

**Car**:
A single vehicle. Spawns at the far end of an approach, travels a through lane,
and may change lanes to turn left or right through the intersection.

## Components

The Simulation's components are **Roads**, **Signals**, and **Cars**. `Cars` is a
single component that owns the whole fleet (the pool), not one component per car.
