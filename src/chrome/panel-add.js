// + Block beside "Block content", for the author who works far down an article: the one in the header is a scroll to
// the top and back away, 34,000 px for five blocks through 1,540 words. The panel is in view while a block is chosen,
// and a new block lands after the chosen one, which is the block the panel is about.
// It is a second trigger of the header's popover (palette-mount.js), so the palette, what it adds and how it waits for
// a save are the same, and Escape or a press outside gives focus back to the button that opened it.

const XHTML = 'http://www.w3.org/1999/xhtml';
/** Under 17 of the browser's text size, the heading leaves room for the sign alone. */
const NARROW = '(width < 17em)';
// The heading's own line and the space under it, as they were: the button is taller, and lies half over that space.
const ROW = 'display: flex; flex-wrap: nowrap; align-items: center; gap: 0.75rem; block-size: 1.5rem;'
  + ' margin-block-end: 0.75rem';
// At 320 px and 200 % text the two have no room side by side: the heading is cut there, and read whole.
const TITLE = 'margin: 0; min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap';

// UI SDK draws a popover's trigger its own way, rounder and higher than the panel's buttons. So the trigger is bare but
// for its focus ring, and holds the face of a small BarkUI button.
const BARE = 'flex: none; display: block; block-size: auto; min-inline-size: 0; padding: 0; border: 0;'
  + ' background: none; cursor: pointer';

/**
 * @param {{ doc: Document, editor: { selected: string[] } & EventTarget, inspector?: Element | null }} ctx
 * @param {HTMLElement} popover the palette's
 */
export function mountPanelAdd({ doc, editor, inspector }, popover) {
  const title = /** @type {HTMLElement | null | undefined} */ (inspector?.querySelector('#block-inspector-label'));
  if (!title) return;
  popover.id ||= 'agility-block-add';
  const trigger = doc.createElement('ui-popover-trigger');
  trigger.setAttribute('for', popover.id);
  const button = /** @type {HTMLButtonElement} */ (doc.createElementNS(XHTML, 'button'));
  button.type = 'button';
  button.dataset.slot = 'popover-trigger';
  button.style.cssText = BARE;
  const face = doc.createElement('span');
  face.dataset.slot = 'button';
  face.dataset.size = 'sm';
  button.title = 'Add a block after this one';
  button.setAttribute('aria-label', '+ Block after this one');
  button.append(face);
  trigger.append(button);
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-panel-add';
  row.style.cssText = ROW;
  title.before(row);
  title.style.cssText = TITLE;
  row.append(title, trigger);

  const narrow = doc.defaultView?.matchMedia?.(NARROW);
  const fit = () => {
    face.textContent = narrow?.matches ? '+' : '+ Block';
    row.style.justifyContent = narrow?.matches ? 'space-between' : 'flex-start';
  };
  narrow?.addEventListener?.('change', fit);
  fit();
  // With several blocks chosen, as with none, the panel is about no single block: its fields are gone, and so is this.
  const sync = () => { trigger.hidden = editor.selected.length !== 1; };
  editor.addEventListener('bp-agility:select', sync);
  sync();
}
