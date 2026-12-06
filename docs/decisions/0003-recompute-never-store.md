# 0003 Recompute, never trust a committed result

Status: accepted, 2026-12-06.

**Decision.** No pass count, score or replay result is committed. CI recomputes fast counts on every run; browser
results live in a proof bundle keyed by the hash of their inputs (app, cases, laws). A claim must cite the bundle
whose input hash equals the one CI computes now.

**Why.** A committed result goes stale silently. Measured on 2026-12-06: Fluid Editor's committed Gate C said
23 of 23 while a fresh replay gave 21 of 23.
