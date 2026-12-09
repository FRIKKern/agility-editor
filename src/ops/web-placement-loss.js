/** The placement data dropped when a surface draws a single-column stack. @param {unknown} layout */
export function webPlacementLoss(layout) {
  return layout === undefined ? undefined : { path: 'layout', reason: 'Web placement becomes a single-column stack' };
}
