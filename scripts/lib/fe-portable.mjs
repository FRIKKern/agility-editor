// Paths: an allowlist of exactly the files the blueprint's port list names (section 8), nothing else. Fluid Editor's
// renderer, its measured page and product data, and every tool that reads its captured fixtures stay out.
export const PORTABLE = new Set([
  'scripts/lib/case-files.mjs', 'scripts/ci-checks.mjs', 'scripts/check-app-modules.mjs', 'scripts/check-names.mjs',
  'scripts/lib/trace.mjs', 'scripts/check-items.mjs', 'scripts/check-fresh.mjs', 'scripts/check-claims.mjs',
  'scripts/ci-count.mjs', 'scripts/replay.mjs', 'scripts/box-diff.mjs', 'scripts/lib/trace-model.mjs',
  'scripts/lib/chrome.mjs', 'scripts/lib/cpu-throttle.mjs', 'scripts/lib/cdp-run.mjs', 'scripts/serve.mjs',
  'scripts/lib/keys-reach.mjs',
  'app/src/editor.js', 'app/src/drag-spacing.js', 'app/src/measure-gaps.js', 'app/src/key-lift.js',
  'app/src/undo-select.js', 'app/src/step-labels.js', 'app/src/drag-axis.js', 'app/src/drag-copy.js',
  'app/src/resize-ratio.js', 'app/src/resize-mirror.js', 'app/src/drag-free.js', 'app/src/drag-across.js',
  'app/src/grid-aria.js', 'app/src/tidy-section.js', 'app/src/group-distribute.js',
]);

// The parity areas the index may name, as Fluid Editor groups its items. A new area is a reviewed change here.
export const AREAS = new Set([
  'Accessibility and order', 'Block types', 'Editor chrome', 'Geometry and snapping', 'Gestures', 'Harness and oracle',
  'History, save and publish', 'Overlap and layers', 'Page and site context', 'Phone layout', 'Published grid CSS',
  'Row stretch', 'Section settings and Stacks', 'Text editing',
]);
