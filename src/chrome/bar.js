// Editor chrome bar built solely from BarkUI parts (seam 5): a ui-segmented-control frame switch (wide | compact)
// and a ui-button Undo inside a ui-toolbar. No native controls made directly, no HTML strings, no colour literals.

const FRAMES = [
  ['wide', 'Wide'],
  ['compact', 'Compact'],
];

/**
 * Builds the chrome bar and wires BarkUI part events.
 * @param {Document} doc
 * @param {{ frame: string, onFrame: (frame: string) => void, onUndo: () => void }} opts
 */
export function createChromeBar(doc, { frame, onFrame, onUndo }) {
  const bar = doc.createElement('div');
  bar.dataset.slot = 'agility-bar';

  const frameControl = doc.createElement('ui-segmented-control');
  frameControl.setAttribute('aria-label', 'Frame');
  frameControl.setAttribute('value', frame);
  const indicator = doc.createElement('ui-segmented-control-indicator');
  frameControl.append(indicator);
  for (const [value, label] of FRAMES) {
    const item = doc.createElement('ui-segmented-control-item');
    item.setAttribute('value', value);
    item.textContent = label;
    frameControl.append(item);
  }
  frameControl.addEventListener('valuechange', (ev) => {
    const next = /** @type {CustomEvent} */ (ev).detail?.value;
    if (typeof next === 'string') onFrame(next);
  });

  const toolbar = doc.createElement('ui-toolbar');
  toolbar.setAttribute('aria-label', 'Edit');
  const undoHost = doc.createElement('ui-button');
  undoHost.setAttribute('disabled', '');
  const undoSlot = doc.createElement('span');
  undoSlot.dataset.slot = 'button';
  undoSlot.textContent = 'Undo';
  undoHost.append(undoSlot);
  toolbar.append(undoHost);

  // Seam 5: chrome reacts to a ui-button press through its slot's native click.
  undoSlot.addEventListener('click', () => {
    if (undoHost.hasAttribute('disabled') || undoSlot.hasAttribute('data-disabled')) return;
    onUndo();
  });

  bar.append(frameControl, toolbar);

  /**
   * Synchronizes the chrome parts with the editor's current state.
   * @param {{ frame: string, canUndo: boolean, undoTitle: string, readOnly: boolean }} state
   */
  function sync({ frame: nextFrame, canUndo, undoTitle, readOnly }) {
    if (frameControl.getAttribute('value') !== nextFrame) frameControl.setAttribute('value', nextFrame);
    const ctrl = /** @type {any} */ (frameControl);
    if ('value' in ctrl && ctrl.value !== nextFrame) ctrl.value = nextFrame;

    const disabled = readOnly || !canUndo;
    undoHost.toggleAttribute('disabled', disabled);
    const btn = /** @type {any} */ (undoHost);
    if ('disabled' in btn && btn.disabled !== disabled) btn.disabled = disabled;
    undoSlot.title = undoTitle || 'Undo';
  }

  return { bar, frameControl, toolbar, undoHost, undoSlot, sync };
}
