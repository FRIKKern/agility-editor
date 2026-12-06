# 0001 No build: raw ESM with JSDoc

Status: accepted, 2026-12-06.

**Decision.** The editor, the checks and the judge are plain ES modules, typed with JSDoc and checked by
`tsc --checkJs` (TypeScript is the only dev dependency). There is no bundler and no compile step.

**Why.** Nothing to install or drift; the same files run in Node and the browser; the four seams are typed in a
declarations-only `src/model/types.d.ts`; Fluid Editor's modules port without a rewrite. A release is `npm pack` of
`src/`, served with an import map.

**Revisit when** the judge's cold-start time on a CI runner says a bundle is needed. That needs a new decision.
