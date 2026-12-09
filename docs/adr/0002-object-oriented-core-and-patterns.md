# 0002: Object-oriented core and named design patterns

- Status: Accepted (2026-12-09)
- Scope: this repo; the same decision as ADR 0002 of the prepaChess repos

## Context

The hexagonal split (ADR 0001) needs an interface per port, an implementation
per adapter and injected dependencies, which is what classes give. The old
code mixed module-level state, closures and a provider class that did
everything.

## Decision

- **Ports are interfaces**; adapters, use cases and domain services are
  classes whose dependencies arrive through the constructor, typed as ports.
  Only the composition root instantiates adapters.
- **Name a class after its role and pattern**: `FsOverlayWriter` (Adapter),
  `WebviewRouter` (Front Controller over a handler map), `SaveDocument`
  (Use case / Command), `PermilleGate` (a Strategy for throttling),
  `HitStore` (a typed-array Repository), `MaximusDocument` (the editor's
  Memento through its undo stack).
- **Composition over inheritance.** No abstract base class without a real
  Template Method.
- **KISS settles ties**: a stateless rule stays a small function
  (`navigateHits`, `patchSparseIndex`), and no pattern is added for show.

## Consequences

- A reader knows what `StreamReplaceWriter` or `ReplaceAll` does before
  opening it.
- Test doubles are plain objects implementing a port.
