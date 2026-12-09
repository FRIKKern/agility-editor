import { SHELL_PROFILES } from '../core/shell-profile.js';

const EDITING_PANELS = Object.freeze(['block-inspector', 'binding-panel', 'history-panel']);

/** Load the chrome module for a panel when the shell needs it. */
export const panelModules = Object.freeze({
  'block-inspector': () => import('./block-inspector.js'),
  'binding-panel': () => import('./binding-panel.js'),
  'history-panel': () => import('./history-panel.js'),
  'place-inspector': () => import('./place-inspector.js'),
  'viewport-bar': () => import('./viewport-bar.js'),
  'surface-bar': () => import('./surface-bar.js'),
  'mail-preview-panel': () => import('./mail-preview-panel.js'),
  'tui-preview-panel': () => import('./tui-preview-panel.js'),
});
export const SHELL_SHAPES = Object.freeze({
  page: Object.freeze({
    primarySurface: 'web',
    surfaces: SHELL_PROFILES['page-builder'].previewTargets,
    panels: Object.freeze([
      ...EDITING_PANELS, 'place-inspector', 'viewport-bar', 'surface-bar', 'mail-preview-panel', 'tui-preview-panel',
    ]),
    frames: Object.freeze(/** @type {const} */ (['wide', 'compact'])),
    defaultFrame: 'wide',
  }),
  email: Object.freeze({
    primarySurface: 'email',
    surfaces: SHELL_PROFILES['email-composer'].previewTargets,
    panels: Object.freeze([...EDITING_PANELS, 'mail-preview-panel']),
    frames: Object.freeze(/** @type {const} */ (['desktop', 'mobile'])),
    defaultFrame: 'desktop',
    frameKind: 'preview-mode',
  }),
  terminal: Object.freeze({
    primarySurface: 'tui',
    surfaces: SHELL_PROFILES['tui-workspace'].previewTargets,
    panels: Object.freeze([...EDITING_PANELS, 'tui-preview-panel']),
    cols: Object.freeze(/** @type {const} */ ([80, 100, 120])),
    defaultCols: 80,
  }),
});

/**
 * Resolve location.search to a shell shape. Only a single known shape parameter selects a shape.
 * @param {unknown} search
 */
export function shapeFromSearch(search) {
  if (typeof search !== 'string') return SHELL_SHAPES.page;
  const shapes = new URLSearchParams(search).getAll('shape');
  if (shapes.length !== 1 || !Object.hasOwn(SHELL_SHAPES, shapes[0])) return SHELL_SHAPES.page;
  return SHELL_SHAPES[/** @type {keyof typeof SHELL_SHAPES} */ (shapes[0])];
}
