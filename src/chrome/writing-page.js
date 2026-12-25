// Agility's own page as a sheet to write on: the sheet fills the window, and the tools are words on it. While nobody
// wants them, Wide, Compact and View are away; Undo and Redo always stand in the row at the top (top-row.js). The look
// is writing-page.css; here is only what a style sheet can't know. An app that embeds the editor gets none of it.
import { lendUndo } from './bar.js';
import { createChromeButton } from './button.js';
import { keepOneHeight } from './one-height.js';
import { locked } from './save-lock.js';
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
  keepOneHeight(header);
  const Observer = win.MutationObserver;
  // The sheet goes to the bottom of the window, whatever the header takes, and the bar's place is part of the air over
  // the title. A new size is written in the next frame: written at once, it would change what is being measured.
  /** @type {Record<string, number>} */ const sizes = {};
  const lay = () => {
    for (const [name, { offsetHeight: high }] of /** @type {const} */ ([['--sheet-top', header], ['--bar', bar]])) {
      if (sizes[name] !== high) root.style.setProperty(name, `${sizes[name] = high}px`);
    }
  };
  if (win.ResizeObserver) {
    const sized = new win.ResizeObserver(() => { win.requestAnimationFrame(lay); });
    for (const node of [header, bar]) sized.observe(node);
  }
  lay();
  // The bar is wanted when the mouse comes near where it stands, at the page's top. Further down the page's own words
  // are there, and so is what the page says under its row. A finger can't come near: there it is seen, but on a phone,
  // where it would push the page down. View, opened from More, wants it until View is shut.
  const phone = win.matchMedia?.(PHONE);
  const viewing = () => !!bar.querySelector('[data-slot=agility-view] [data-open]');
  const want = (/** @type {boolean} */ on) => { if (!viewing()) bar.toggleAttribute('data-wanted', on); };
  doc.addEventListener('pointermove', (event) => {
    const { top, bottom } = bar.getBoundingClientRect(), y = event.clientY;
    want(event.pointerType === 'mouse' && win.scrollY <= 0 && y >= top && y <= bottom + 16 && !phone?.matches
      && !find('[data-hang]'));
  }, { passive: true });
  root.addEventListener('pointerleave', () => { want(false); });
  let asked = false;
  bar.addEventListener('openchange', (event) => {
    const open = /** @type {CustomEvent} */ (event).detail?.value;
    if (open) asked = bar.hasAttribute('data-wanted') && root.hasAttribute('data-away');
    if (open !== false) return;
    bar.removeAttribute('data-wanted');
    win.setTimeout(home);
  }, true); // it doesn't bubble
  // Opened from More, the bar goes when View is shut, and the focus goes back there.
  const home = () => {
    if (!asked || viewing() || !bar.contains(doc.activeElement)) return;
    asked = false;
    find('#more button')?.focus({ preventScroll: true });
  };
  bar.addEventListener('focusin', () => { win.setTimeout(home); });
  doc.addEventListener('pointerdown', () => { if (!viewing()) asked = false; }, true);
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
    const undo = find('[data-slot=toolbar] ui-button[aria-label=Undo] [data-slot=button]');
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
      // Off because the page is locked, the button may still have something to undo.
      if (!typed || lent || !undo?.hasAttribute('data-disabled') || locked(/** @type {any} */ (editor))) return;
      lent = text;
      back = lendUndo(bar, { title: 'Undo what you wrote', run: () => /** @type {any} */ (editor).undo() });
    };
    canvas.addEventListener('focusin', ({ target }) => {
      const text = /** @type {HTMLTextAreaElement} */ (target);
      if (text.matches(TEXT) && !words.has(text)) words.set(text, text.value);
    });
    canvas.addEventListener('input', lend);
    // What had the button may be over while the words stand, as a picture on its way that Undo gave up.
    if (undo) new Observer(lend).observe(undo, { attributeFilter: ['data-disabled'] });
    // A button that stays off when the page is no longer locked tells nothing.
    new Observer(lend).observe(editor, { attributeFilter: ['readonly', 'draft-saving'] });
    new Observer(() => {
      written();
      lend();
    }).observe(canvas, { childList: true, subtree: true });
    // Wider, what went is back over the open text, and the air for it goes.
    phone?.addEventListener?.('change', () => {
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

/** What is away stands in More too, so that it can be found: before Reset, the gravest choice there.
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
  content.insertBefore(box, content.querySelector(':scope > #reset'));
}
