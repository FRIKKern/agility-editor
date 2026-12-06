# 0005 Fluid Editor is the detail lab

Status: accepted, 2026-12-06.

**Decision.** What Fluid Editor already solved is ported, not re-derived: its tools and pure modules, with a
provenance header and a NOTICE entry, at a sha pinned in `fe/index.json`. Its fitted interaction rules become this
repo's laws, each citing its Fluid Editor id as `source`.

**Never copied:** the material Fluid Editor recorded from the site it studied (its traces, findings, captured CSS,
page data, recorded ids, markup and selectors). Laws cite those by id only. Whether a main-only CI job may read
Fluid Editor's traces in place is the owner's decision.
