// + Block beside the name of what is chosen, for the author who works far down an article: the one in the header is a
// scroll to the top and back away, 34,000 px for five blocks through 1,540 words. The panel is in view while a block is
// chosen, and a new block lands after the chosen one, which is the block the panel is about.
// It is a second trigger of the header's popover (palette-mount.js), so the palette and what it adds are the same, and
// Escape, a press outside or a block that can't be shown yet gives focus back to the button that opened it.

const XHTML = 'http://www.w3.org/1999/xhtml';
/** Under 17 of the browser's text size the heading has a row of its own (panel-line.js). */
export const NARROW = '(width < 17em)';
/** Under 22 there is room for the sign alone, beside a name as long as Paragraph and the two arrows (panel-move.js). */
export const SIGN = '(width < 22em)';
const ROW = 'display: flex; flex-wrap: nowrap; align-items: center; gap: 0.75rem;'
  + ' min-block-size: calc(var(--ui-spacing) * 9)';
// At 320 px and 200 % text the two have no room side by side: the heading is cut there, and read whole.
const TITLE = 'margin: 0; min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap';

// UI SDK draws a popover's trigger as a button of its own, a little higher than BarkUI's, with an even curve. The
// header sizes its triggers and cuts their corners in BarkUI's stitches (standalone-header.js); so does this one.
const SIZE = 'flex: none; block-size: calc(var(--ui-spacing) * 9); padding-inline: calc(var(--ui-spacing) * 3.5);'
  + ' font-size: 0.875rem; line-height: 1';
const C = 'var(--bark-corner)', S = 'var(--bark-corner-step)', FC = `calc(100% - ${C})`, FS = `calc(100% - ${S})`;
const STITCHED = `polygon(0 ${C}, ${S} ${C}, ${S} ${S}, ${C} ${S}, ${C} 0, ${FC} 0, ${FC} ${S}, ${FS} ${S}, ${FS} ${C},
  100% ${C}, 100% ${FC}, ${FS} ${FC}, ${FS} ${FS}, ${FC} ${FS}, ${FC} 100%, ${C} 100%, ${C} ${FS}, ${S} ${FS},
  ${S} ${FC}, 0 ${FC})`;

/** Cuts a trigger's corners. The cut would take the focus ring with it, and the edge in forced colours.
 * @param {HTMLElement} button @returns {() => void} stops looking at the colours, for a button that is taken down */
export function stitch(button) {
  const forced = button.ownerDocument?.defaultView?.matchMedia?.('(forced-colors: active)');
  const cut = () => {
    button.style.clipPath = forced?.matches || button.matches?.(':focus-visible') ? 'none' : STITCHED;
  };
  for (const type of ['focus', 'blur']) button.addEventListener(type, cut);
  forced?.addEventListener?.('change', cut);
  cut();
  return () => forced?.removeEventListener?.('change', cut);
}

/**
 * @param {{ doc: Document, inspector?: Element | null }} ctx
 * @param {{ popover: HTMLElement & { open?: boolean }, triggers: HTMLElement[] }} palette
 */
export function mountPanelAdd({ doc, inspector }, { popover, triggers }) {
  const title = /** @type {HTMLElement | null | undefined} */ (inspector?.querySelector('#block-inspector-label'));
  if (!title) return;
  popover.id ||= 'agility-block-add';
  const trigger = doc.createElement('ui-popover-trigger');
  trigger.setAttribute('for', popover.id);
  const button = /** @type {HTMLButtonElement} */ (doc.createElementNS(XHTML, 'button'));
  button.type = 'button';
  button.dataset.slot = 'popover-trigger';
  button.style.cssText = SIZE;
  button.title = 'Add a block after this one';
  button.setAttribute('aria-label', '+ Block after this one');
  trigger.append(button);
  triggers.push(button);
  stitch(button);
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-panel-add';
  row.style.cssText = ROW;
  title.before(row);
  title.style.cssText = TITLE;
  row.append(title, trigger);

  const narrow = doc.defaultView?.matchMedia?.(NARROW), small = doc.defaultView?.matchMedia?.(SIGN);
  const fit = () => {
    button.textContent = small?.matches ? '+' : '+ Block';
    // The sign alone is narrower than a finger needs. On two rows, with large text, it is wide enough by itself.
    button.style.minInlineSize = small?.matches && !narrow?.matches ? 'calc(var(--ui-spacing) * 8)' : '';
    row.style.justifyContent = narrow?.matches ? 'space-between' : 'flex-start';
  };
  for (const size of [narrow, small]) size?.addEventListener?.('change', fit);
  fit();
  // The inspector knows whether it is about one block, also when nothing is said of a choice: after Reset, a newer page
  // or a deleted block (block-inspector.js). Its Apply row goes with the fields then, and this goes with that row.
  const actions = title.closest('.panel')?.querySelector(':scope > [data-slot=agility-block-actions]');
  if (!actions) return;
  // A palette opened from here goes too: there is no block left for its choice to follow.
  const sync = () => {
    trigger.hidden = actions.hasAttribute('hidden');
    row.hidden = title.hidden; // nothing chosen (panel-name.js)
    if (trigger.hidden && button.getAttribute('aria-expanded') === 'true') popover.open = false;
  };
  const win = /** @type {typeof globalThis} */ (/** @type {unknown} */ (doc.defaultView));
  const watch = new win.MutationObserver(sync);
  for (const node of [actions, title]) watch.observe(node, { attributes: true, attributeFilter: ['hidden'] });
  sync();
}
