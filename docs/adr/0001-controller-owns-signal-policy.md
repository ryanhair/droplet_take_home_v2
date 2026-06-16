# Signal-timing policy lives in the Controller, not the Simulation

The "smart signal" feature (change lights based on cars waiting) creates an
apparent `Cars ↔ Signals` cycle: cars obey signals, signals react to demand. We
broke it by recognizing that *deciding when to change a light* is **policy**,
and policy belongs to the external Controller (`traffic_controller`), not to the
`Signals` component.

So the Simulation provides **mechanism** only:
- `Cars` read signal state to obey it (one-way `Cars → Signals` via an injected
  read-only `SignalView`).
- `Cars` produce **demand** (is a car waiting for an approach + movement), which
  the Simulation surfaces as a public **getter**.
- The Controller reads demand and calls `setSignal(...)`, closing the loop.

`Signals` never reads `Cars`. There is no component cycle and no shared mutable
state. The alternative — putting smart-timing inside the sim and wiring
`Cars ↔ Signals` with ports + two-phase construction — was rejected: it adds
machinery for logic that belongs in the Controller, and couples two components
that should stay independent.
