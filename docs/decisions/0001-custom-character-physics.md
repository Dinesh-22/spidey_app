# 1. Rapier for queries only; custom character and rope

**Decision.** Static colliders and shape casts come from Rapier. The hero, rope and traffic are integrated by our own fixed-step code.
**Why.** Rope behaviour is the game: it needs exact control of slack, reel and energy. A solver joint hides those and couples feel to iteration counts.
**Alternatives.** Rapier's character controller plus a rope joint (less code, less control); a fully custom broadphase (no benefit).
**Cost.** We own tunnelling and depenetration, covered by tests at the hard speed cap. Moving traffic pushes the hero through the same swept mover.
