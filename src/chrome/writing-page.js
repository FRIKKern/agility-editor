// Agility's own page as a sheet to write on: the sheet fills the window, the tools are words on it, and one button at a
// time is filled, the next step. While nobody wants them, Wide, Compact and View are away; what can be undone always
// has its Undo. The look is writing-page.css; here is only what a style sheet can't know. An app that embeds the
// editor gets none of it.
import { createChromeButton } from './button.js';
import { syncValue, onCommittedValue } from './value-part.js';
import { choice, PHONE } from './view-menu.js';

const TEXT = '[data-slot=agility-text]', CANVAS = '[data-slot=agility-canvas]';

/** Turns the look on, before anything is mounted. @param {Document} doc */
export function layTheSheet(doc) { doc.documentElement.dataset.sheet = ''; }

/** @param {Document} doc @param {HTMLElement} editor */
export function mountWritingPage(doc, editor) {
  const win = doc.defaultView, root = doc.documentElement;
  const find = (/** @type {string} */ part, /** @type {ParentNode} */ within = doc) =>
    /** @type {HTMLElement | null} */ (within.querySelector(part));
  const header = find('.top'), bar = find('[data-slot=agility-bar]', editor), canvas = find(CANVAS, editor);
  if (!win || !header || !bar) return;
  // Undo first: it stands at the page's edge, and stays there when the rest goes and comes. Tab follows.
  const steps = find(':scope > [data-slot=toolbar]', bar);
  if (steps) bar.prepend(steps);
  const Observer = win.MutationObserver;
  const check = find('#check [data-slot=button]'), publish = find('[data-slot=agility-publish] [data-slot=button]');
  // The next step alone is filled: Check page, and Publish request once this version has passed.
  const weigh = () => {
    const passed = !!publish && !publish.hasAttribute('data-disabled');
    if (check) check.dataset.variant = passed ? 'ghost' : 'solid';
    if (publish) publish.dataset.variant = passed ? 'solid' : 'ghost';
  };
  if (publish && Observer) new Observer(weigh).observe(publish, { attributeFilter: ['data-disabled'] });
  weigh();
  // The line under the bar, only while the page runs under it.
  const under = () => { bar.toggleAttribute('data-under', win.scrollY > 0 && bar.getBoundingClientRect().top <= 0); };
  win.addEventListener('scroll', under, { passive: true });
  // The sheet goes to the bottom of the window, whatever the header takes, and the bar's place is part of the air over
  // the title. A new size is written in the next frame: written at once, it would change what is being measured.
  /** @type {Record<string, number>} */ const sizes = {};
  const lay = () => {
    for (const [name, { offsetHeight: high }] of /** @type {const} */ ([['--sheet-top', header], ['--bar', bar]])) {
      if (sizes[name] !== high) root.style.setProperty(name, `${sizes[name] = high}px`);
    }
    under();
  };
  if (win.ResizeObserver) {
    const sized = new win.ResizeObserver(() => { win.requestAnimationFrame(lay); });
    for (const node of [header, bar]) sized.observe(node);
  }
  lay();
  // The bar is wanted when the mouse comes near where it stands. A finger can't come near: there it is seen.
  const mouse = win.matchMedia?.('(hover: hover)');
  const hands = () => { root.toggleAttribute('data-mouse', !!mouse?.matches); };
  mouse?.addEventListener?.('change', hands);
  hands();
  doc.addEventListener('pointermove', (event) => {
    const { top, bottom } = bar.getBoundingClientRect(), y = event.clientY;
    bar.toggleAttribute('data-wanted', event.pointerType === 'mouse' && y >= Math.min(0, top) && y <= bottom + 16);
  }, { passive: true });
  root.addEventListener('pointerleave', () => { bar.removeAttribute('data-wanted'); });
  if (canvas && Observer) {
    // On a phone what is over the text goes while it is written. The word that was pressed stands still all the same:
    // the page scrolls by what went, and what it can't scroll at its very top stays as air over the text (--kept).
    const written = () => {
      const text = find(TEXT, canvas), on = !!text;
      // A text opened by key keeps its frame, so that it is seen where the focus went. After a press the caret says it.
      if (text && !text.dataset.by) text.dataset.by = canvas.hasAttribute('data-keys') ? 'key' : 'press';
      if (on === root.hasAttribute('data-writing')) return;
      const place = () => canvas.getBoundingClientRect().top, was = place();
      root.toggleAttribute('data-writing', on);
      root.style.removeProperty('--kept');
      const kept = on ? Math.max(0, was - place() - win.scrollY) : 0;
      if (kept) root.style.setProperty('--kept', `${kept}px`);
      const moved = place() - was;
      if (moved) win.scrollBy({ top: moved, behavior: 'instant' });
    };
    new Observer(written).observe(canvas, { childList: true, subtree: true });
    // Wider, what went is back over the open text, and the air for it goes.
    win.matchMedia?.(PHONE)?.addEventListener?.('change', () => { root.style.removeProperty('--kept'); });
  }
  // View's button says what is on in it, as "View: test text". Then the row stays: the page isn't shown as it is.
  // View is mounted after this (../element/standalone.js), so it is looked up each time.
  const shows = () => {
    const view = find('[data-slot=agility-view]', bar);
    view?.toggleAttribute('data-on', /:/.test(find('button', view)?.textContent ?? ''));
  };
  if (Observer) new Observer(shows).observe(bar, { childList: true, characterData: true, subtree: true });
  shows();
  inMore(doc, bar, find('#more ui-popover-content'));
}

/** What is away stands in More too, so that it can be found. @param {Document} doc @param {HTMLElement} bar
 * @param {HTMLElement | null} content More's */
function inMore(doc, bar, content) {
  const sizes = /** @type {import('./value-part.js').ValuePart | null} */ (
    bar.querySelector(':scope > [data-slot=segmented-control]'));
  const more = /** @type {HTMLElement & { open?: boolean } | null} */ (content?.closest('ui-popover') ?? null);
  if (!sizes || !more || !content) return;
  const { control } = choice(doc, 'Page layout', [['wide', 'Wide'], ['compact', 'Compact']]);
  const now = () => syncValue(control, sizes.getAttribute('value'));
  onCommittedValue(control, (value) => {
    /** @type {HTMLElement | null} */ (sizes.querySelector(`[value="${value}"]`))?.click();
  });
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(now).observe(sizes, { attributeFilter: ['value'] });
  now();
  const view = createChromeButton(doc, 'View', () => {
    more.open = false;
    bar.setAttribute('data-wanted', '');
    /** @type {HTMLElement | null} */ (bar.querySelector('[data-slot=agility-view] button'))?.click();
  });
  view.slot.title = 'Preview width, grid guides and test text';
  view.setDisabled(false);
  const box = doc.createElement('div');
  box.dataset.slot = 'agility-more-page';
  box.style.cssText = 'display:grid;gap:0.75rem;justify-items:start;margin-block-end:0.75rem';
  box.append(control, view.host);
  content.querySelector('ui-popover-title')?.after(box);
}
