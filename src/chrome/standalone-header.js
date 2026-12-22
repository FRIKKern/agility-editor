// The standalone page's header. Publishing is one pair, Check page then Publish request, and Reset waits in More so
// it never sits beside them. Undo and Redo stay in the editor's own bar, over the canvas they change.
import { besideCheckPage } from './bar.js';
import { EDGE, ROW_HEIGHT, rowHeight, TRIGGER, UNSEEN } from './calm-bar.js';
import { saidPlace } from './said-place.js';

// The page's nav gives its popover triggers a button's stepped clip; index.html applies it and the ring.
const CORNER = `polygon(
  0 var(--c), var(--s) var(--c), var(--s) var(--s), var(--c) var(--s), var(--c) 0,
  var(--fc) 0, var(--fc) var(--s), var(--fs) var(--s), var(--fs) var(--c), 100% var(--c),
  100% var(--fc), var(--fs) var(--fc), var(--fs) var(--fs), var(--fc) var(--fs), var(--fc) 100%,
  var(--c) 100%, var(--c) var(--fs), var(--s) var(--fs), var(--s) var(--fc), 0 var(--fc)
)`;
// Beside Check page, what the check found, in a place of one size, so a new result moves no button: two lines, the
// first words if there are more (Proof has them all), and as wide as one row of controls leaves free.
const FOUND = 'flex:none;margin:0 0 0 8px;font-size:0.8125rem;line-height:1.25;max-block-size:2.5em;text-align:end;'
  + 'overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;'
  + 'inline-size:clamp(76px, 100vw - 884px, 300px)';
/** Where the header is two rows, and where Live page goes into More so that a wider one still is one row. */
const PHONE = '(width < 600px)', TIGHT = '(width < 960px)';
const XHTML = 'http://www.w3.org/1999/xhtml';
// Under its trigger, its start edge on the trigger's, kept 16 px inside the window.
const PLACEMENT = { side: 'bottom', align: 'start', 'side-offset': '8', 'collision-padding': '16' };

/**
 * Puts Reset in More, a popover where Reset stood, so it never sits beside Check page. Call it before the page boots:
 * Reset keeps its element, its listeners and its dialog, whose focus returns to More.
 * @param {Document} doc
 */
export function mountMore(doc) {
  const reset = doc.getElementById('reset');
  if (!reset || reset.closest('ui-popover')) return;
  const more = doc.createElement('ui-popover');
  more.id = 'more';
  const trigger = doc.createElement('ui-popover-trigger');
  const button = /** @type {HTMLButtonElement} */ (doc.createElementNS(XHTML, 'button'));
  Object.assign(button, { type: 'button', title: 'More page actions', textContent: 'More' });
  button.dataset.slot = 'button';
  trigger.append(button);
  const content = doc.createElement('ui-popover-content');
  for (const [name, value] of Object.entries(PLACEMENT)) content.setAttribute(name, value);
  // It is 10 to 20 rem wide, at least 320 px at 200 % text: in a 320 px window it ran 16 px off. It keeps 16 px in.
  const room = '100vw - 32px';
  Object.assign(content.style, { minInlineSize: `min(10rem, ${room})`, maxInlineSize: `min(20rem, ${room})` });
  const title = doc.createElement('ui-popover-title');
  title.textContent = 'Page';
  reset.replaceWith(more);
  content.append(title, reset);
  more.append(trigger, content);
}

/** What the check found, in the bar's own line where the header has no room for it, while nothing else is said there.
 * Alone it needs its subject. The header's own words stay for a screen reader.
 * @param {Element} editor @param {HTMLElement} found @param {MediaQueryList | undefined} tight */
function sayFound(editor, found, tight) {
  const line = saidPlace(editor), doc = editor.ownerDocument;
  const Observer = doc.defaultView?.MutationObserver;
  if (!line || !Observer) return;
  const words = doc.createElement('p');
  words.dataset.slot = 'agility-found';
  words.setAttribute('aria-hidden', 'true');
  // One line, in the note's own row, so neither makes the bar higher.
  words.style.cssText = 'grid-area:1/1;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  line.append(words);
  const draw = () => {
    const busy = [...line.children].some((node) => node !== words && node.textContent);
    const text = [...found.childNodes].map((node) => /** @type {HTMLElement} */ (node).style?.display === 'none' ? ''
      : node.textContent).join('').trim();
    const next = busy || !tight?.matches ? '' : text === 'Not checked yet' ? 'Page not checked yet' : text;
    words.style.display = next ? '' : 'none';
    if (words.textContent !== next) words.textContent = next;
  };
  const watch = new Observer(draw), all = { childList: true, characterData: true, subtree: true };
  watch.observe(line, all);
  watch.observe(found, { ...all, attributes: true });
  tight?.addEventListener?.('change', draw);
  draw();
}

/**
 * Lays out the header after its panels have joined it, in one row: what you make to the left (the name, + Block and
 * the surfaces), what you end with to the right (Live page, More, what the check found, Check page, Publish request).
 * On a phone it is two rows. index.html breaks the nav in two with an empty line, whose gap is the space at the foot.
 * @param {{ doc: Document, editor: Element, nav: Element | null }} ctx
 */
export function mountHeader({ doc, editor, nav }) {
  if (!nav) return;
  const header = /** @type {HTMLElement | null} */ (nav.closest('.top'));
  const check = doc.getElementById('check'), more = doc.getElementById('more');
  const publish = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-publish]'));
  const find = (/** @type {string} */ part) => /** @type {HTMLElement | null} */ (nav.querySelector(part));
  const add = find('[data-slot=agility-block-popover]'), surfaces = find('[data-slot=segmented-control]');
  const found = find('[data-slot=agility-surface-parity]'), shown = find('[data-slot=agility-surface-status]');
  const live = /** @type {HTMLElement | null} */ (header?.querySelector('a[href="/live"]') ?? null);
  if (publish) {
    besideCheckPage(publish);
    publish.style.cssText = 'display:grid;position:relative';
    // Why it is off: "Not checked yet" stands right beside it, so the sentence is only read out, and in its tooltip.
    const note = publish.querySelector('small');
    if (note) note.style.cssText = UNSEEN;
  }
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (nav.querySelectorAll('ui-popover-trigger > button'))) {
    Object.assign(node.style, TRIGGER);
    node.style.setProperty('--c', 'var(--bark-corner)');
    node.style.setProperty('--s', 'var(--bark-corner-step)');
    node.style.setProperty('--fc', 'calc(100% - var(--c))');
    node.style.setProperty('--fs', 'calc(100% - var(--s))');
    node.style.setProperty('--trigger-corner', CORNER);
  }
  // The surface switch wraps rather than run past a narrow window: at 390 px and 200 % text Terminal was 57 px out.
  if (surfaces) surfaces.style.flexWrap = 'wrap';
  rowHeight(surfaces);
  // The switch says which surface it is.
  if (shown) shown.style.cssText = UNSEEN;
  if (add) nav.prepend(add);
  const last = doc.createElement('div');
  last.dataset.slot = 'agility-header-end';
  last.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;'
    + 'margin-inline-start:auto';
  nav.append(last);
  last.append(...[more, found, check, publish].filter((node) => node !== null));
  /** @type {HTMLElement} */ (nav).style.display = 'contents';
  if (!header) return;
  const brand = /** @type {HTMLElement} */ (header.firstElementChild);
  if (brand !== nav) brand.style.cssText = `display:flex;align-items:center;min-block-size:${ROW_HEIGHT}`;
  const phone = doc.defaultView?.matchMedia?.(PHONE), tight = doc.defaultView?.matchMedia?.(TIGHT);
  const fit = () => {
    const small = Boolean(phone?.matches), away = Boolean(tight?.matches);
    header.style.cssText = `align-items:center;justify-content:flex-start;gap:${small ? '4px 8px' : '0.5rem'};`
      + `padding:${small ? '6px' : '0.5rem'} ${EDGE} 0`;
    if (found) found.style.cssText = away ? UNSEEN : FOUND;
    // The phone's second row: More under the name, the pair at the end.
    last.style.flex = small ? '1 1 100%' : '';
    if (more) more.style.marginInlineEnd = small ? 'auto' : '';
    for (const item of /** @type {NodeListOf<HTMLElement>} */ (surfaces?.querySelectorAll('[value]') ?? [])) {
      item.style.paddingInline = small ? '6px' : '';
    }
    // After Reset, which More has had first since it was made.
    if (live && away) more?.querySelector('ui-popover-content')?.append(live);
    else if (live) last.prepend(live);
    // Its focus ring is its own (live-link.js), so only its place is set.
    if (live) Object.assign(live.style,
      { marginBlock: away ? '0.75rem 0.25rem' : '', marginInlineEnd: away ? '' : '0.5rem' });
  };
  if (found) sayFound(editor, found, tight);
  fit();
  for (const width of [phone, tight]) width?.addEventListener?.('change', fit);
}
