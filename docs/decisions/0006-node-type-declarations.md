# 0006 Node's type declarations are the second dev dependency

Status: accepted, 2026-12-06. Amends 0001's "TypeScript is the only dev dependency".

**Decision.** `@types/node` joins `typescript` as a pinned dev dependency, so `tsc --checkJs` can check the Node
scripts, checks and judge (`node:` modules and `process`). Nothing at run time depends on either; there is still
no build.

**Why.** Without it, every Node file fails the typecheck on its imports, and the alternative (checking only
browser code) would leave the checks themselves unchecked.
