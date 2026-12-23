// Agility's own page as a sheet to write on: the sheet fills the window, the tools are words on it, and one button at a
// time is filled, the next step. While nobody wants them, Wide, Compact and View are away; what can be undone always
// has its Undo. The look is writing-page.css; here is only what a style sheet can't know. An app that embeds the
// editor gets none of it.
import { lendUndo } from './bar.js';
import { createChromeButton } from './button.js';
import { syncValue, onCommittedValue } from './value-part.js';
import { choice, PHONE } from './view-menu.js';

const TEXT = '[data-slot=agility-text]', CANVAS = '[data-slot=agility-canvas]';

/** Turns the look on, before anything is mounted. @param {Document} doc */
export function layTheSheet(doc) { doc.documentElement.dataset.sheet = ''; }

/** After the header and View, which it puts in order. @param {Document} doc @param {HTMLElement} editor */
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
  doc.addEventListener('pointermove', (event) => {
    const { top, bottom } = bar.getBoundingClientRect(), y = event.clientY;
    bar.toggleAttribute('data-wanted', event.pointerType === 'mouse' && y >= Math.min(0, top) && y <= bottom + 16);
  }, { passive: true });
  root.addEventListener('pointerleave', () => { bar.removeAttribute('data-wanted'); });
  if (canvas && Observer) {
    // On a phone what is over the text goes while it is written. The word that was pressed stands still all the same:
    // the page scrolls by what went, and what it can't scroll at its very top stays as air over the text (--kept).
    // Opened by key or by the page itself, nobody aims at a word, and a phone's keyboard needs the room: no air.
    let hand = false, held = false, went = 0;
    /** The frame of the text a key was pressed in. @type {string | undefined} */ let from;
    /** @type {number | undefined} */ let timer;
    const written = () => {
      const text = find(TEXT, canvas), on = !!text;
      // A text found by key has a frame, so that it is seen where the focus went. After a press the caret says it, and
      // so it does in the next one, when the author goes on from there with Enter.
      if (text && !text.dataset.by) text.dataset.by = from ?? (canvas.hasAttribute('data-keys') ? 'key' : 'press');
      // A press that closes a text may open the next: nothing comes back under the finger until it is over.
      if (on === root.hasAttribute('data-writing') || (held && !on)) return;
      const place = () => canvas.getBoundingClientRect().top, was = place();
      root.toggleAttribute('data-writing', on);
      root.style.removeProperty('--kept');
      const short = on ? Math.max(0, was - place() - win.scrollY) : 0;
      if (short && hand) root.style.setProperty('--kept', `${short}px`);
      // What the text went up at the page's top it comes down again.
      const moved = place() - was - (on ? 0 : Math.max(0, went - win.scrollY));
      went = hand ? 0 : short;
      if (moved) win.scrollBy({ top: moved, behavior: 'instant' });
    };
    // The click comes after the finger is up, and a double-click's second press soon after. They find the page as it
    // was.
    // Pressed anywhere else, the tools are back with the click.
    const over = (/** @type {Event} */ { type }) => {
      win.clearTimeout(timer);
      timer = win.setTimeout(() => { held = false; written(); }, type === 'click' && !hand ? 0 : 300);
    };
    doc.addEventListener('pointerdown', ({ target }) => {
      hand = canvas.contains(/** @type {Node} */ (target));
      held = true;
      from = undefined;
      win.clearTimeout(timer);
    }, true);
    for (const end of ['pointerup', 'pointercancel', 'click']) doc.addEventListener(end, over, true);
    doc.addEventListener('keydown', ({ target }) => {
      hand = held = false;
      from = /** @type {HTMLElement | null} */ (/** @type {Element} */ (target).closest?.(TEXT))?.dataset.by;
      written(); // a menu may have taken the release
    }, true);
    // The first letters on a page are no step yet, so the bar has nothing to undo. Undo puts them in the page and takes
    // them back, as ⌘Z does, so it is lent that for as long as the text they are in is open and has them.
    const undo = find('ui-button[aria-label=Undo] [data-slot=button]', bar);
    /** The words each text was opened with. @type {WeakMap<Element, string>} */ const words = new WeakMap();
    /** @type {Element | null} */ let lent = null;
    let back = () => {};
    const lend = () => {
      const text = /** @type {HTMLTextAreaElement | null} */ (find(TEXT, canvas));
      const typed = !!text && words.has(text) && words.get(text) !== text.value;
      if (lent && !(typed && lent === text)) {
        lent = null;
        back();
      }
      if (!typed || lent || !undo?.hasAttribute('data-disabled')) return;
      lent = text;
      back = lendUndo(bar, { title: 'Undo what you wrote', run: () => /** @type {any} */ (editor).undo() });
    };
    canvas.addEventListener('focusin', ({ target }) => {
      const text = /** @type {HTMLTextAreaElement} */ (target);
      if (text.matches(TEXT) && !words.has(text)) words.set(text, text.value);
    });
    canvas.addEventListener('input', lend);
    new Observer(() => {
      written();
      lend();
    }).observe(canvas, { childList: true, subtree: true });
    // Wider, what went is back over the open text, and the air for it goes.
    win.matchMedia?.(PHONE)?.addEventListener?.('change', () => {
      root.style.removeProperty('--kept');
      went = 0;
    });
  }
  // View's button says what is on in it, as "View: test text". Then the row stays: the page isn't shown as it is.
  const view = find('[data-slot=agility-view]', bar), named = view && find('button', view);
  const shows = () => { view?.toggleAttribute('data-on', /:/.test(named?.textContent ?? '')); };
  if (named && Observer) new Observer(shows).observe(named, { childList: true, characterData: true, subtree: true });
  shows();
  inMore(doc, bar, find('#more ui-popover-content'));
}

/** What is away stands in More too, so that it can be found: last, so More opens on Reset as before.
 * @param {Document} doc @param {HTMLElement} bar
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
  box.style.cssText = 'display:grid;gap:0.75rem;justify-items:start;margin-block-start:0.75rem';
  box.append(control, view.host);
  content.append(box);
}
