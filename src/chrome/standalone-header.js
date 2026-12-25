// The standalone page's header, one row. Publishing is one pair, Check page then Publish request, and Reset waits in
// More so it never sits beside them. Undo and Redo come up here from the editor's own bar, and so does what the page
// says. An app that embeds the editor has them in the bar.
import { besideCheckPage } from './bar.js';
import { EDGE, ROW_HEIGHT, rowHeight, TRIGGER, UNSEEN } from './calm-bar.js';
import { drawFound } from './found-words.js';
import { mountPublishWhy } from './publish-why.js';
import { saidPlace } from './said-place.js';
import { isSoft } from '../canvas/feel.js';
import { drawArrows } from './soft-row.js';
import { hangWhatIsLong } from './said-hang.js';
import { keepRowInView, showNextStep } from './top-row.js';
import { layTheSheet } from './writing-page.js';

export { mountWritingPage } from './writing-page.js';

// The page's nav gives its popover triggers a button's stepped clip; index.html applies it and the ring.
const CORNER = `polygon(
  0 var(--c), var(--s) var(--c), var(--s) var(--s), var(--c) var(--s), var(--c) 0,
  var(--fc) 0, var(--fc) var(--s), var(--fs) var(--s), var(--fs) var(--c), 100% var(--c),
  100% var(--fc), var(--fs) var(--fc), var(--fs) var(--fs), var(--fc) var(--fs), var(--fc) 100%,
  var(--c) 100%, var(--c) var(--fs), var(--s) var(--fs), var(--s) var(--fc), 0 var(--fc)
)`;
/** Where the header is two rows; where text is so large that messages have no room in the row; and where one of the
 * last two buttons shows, and the surfaces go into More, so that a wider header is one row. 600 and 1000 px at 16 px
 * text. */
const PHONE = '(width < 600px)', LARGE = '(width < 37.5em)', TIGHT = '(width < 62.5em)';
const XHTML = 'http://www.w3.org/1999/xhtml';
// Under its trigger, its start edge on the trigger's, kept 16 px inside the window.
const PLACEMENT = { side: 'bottom', align: 'start', 'side-offset': '8', 'collision-padding': '16' };

/**
 * Puts Reset in More, a popover where Reset stood, so it never sits beside Check page. Call it before the page boots:
 * Reset keeps its element, its listeners and its dialog, whose focus returns to More.
 * @param {Document} doc
 */
export function mountMore(doc) {
  layTheSheet(doc);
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

/**
 * Lays out the header after its panels have joined it, in one row: to the left what the hand uses, the name, + Block,
 * Undo and Redo, then what the page has to say; to the right the surfaces, More, Check page and Publish request.
 * All to the left of the messages has one width, so Undo never moves. The surfaces are in More where there is little
 * room, but for a page that shows Email or Terminal. A phone has two rows: More at the end of the first, the next step
 * at the end of the second; there an open Email or Terminal has the surfaces on a third.
 * @param {{ doc: Document, editor: Element, nav: Element | null }} ctx
 */
export function mountHeader({ doc, editor, nav }) {
  const header = /** @type {HTMLElement | null | undefined} */ (nav?.closest('.top')), win = doc.defaultView;
  if (!nav || !header) return;
  const find = (/** @type {string} */ part, /** @type {ParentNode} */ within = nav) =>
    /** @type {HTMLElement | null} */ (within.querySelector(part));
  const check = doc.getElementById('check'), reset = doc.getElementById('reset');
  const more = /** @type {HTMLElement & { open?: boolean } | null} */ (doc.getElementById('more'));
  const add = find('[data-slot=agility-block-popover]'), surfaces = find('[data-slot=segmented-control]');
  const tabs = /** @type {HTMLElement | null | undefined} */ (surfaces?.closest('[data-slot=agility-surface-bar]'));
  const found = find('[data-slot=agility-surface-parity]'), shown = find('[data-slot=agility-surface-status]');
  const publish = find('[data-slot=agility-publish]', editor), bar = find('[data-slot=agility-bar]', editor);
  const steps = bar && find(':scope > [data-slot=toolbar]', bar), live = find('a[href="/live"]', header);
  if (publish) {
    besideCheckPage(publish);
    // Why it is off is only read out, and in its tooltip. A press says it, and goes to what comes first.
    const note = publish.querySelector('small');
    publish.style.cssText = 'position:relative';
    if (note) note.style.cssText = UNSEEN;
    mountPublishWhy({ doc, editor, group: publish });
  }
  const [phone, large, tight] = [PHONE, LARGE, TIGHT].map((width) => win?.matchMedia?.(width));
  const redraw = found && drawFound({ doc, editor, found, narrow: () => Boolean(tight?.matches) });
  const said = /** @type {HTMLElement | null} */ (saidPlace(editor)?.parentElement ?? null);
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
  const last = doc.createElement('div');
  last.dataset.slot = 'agility-header-end';
  last.style.cssText = 'display:flex;align-items:center;gap:calc(var(--apart, 24px) - var(--word, 12px));flex:none';
  // On a phone the first row ends after More.
  const turn = doc.createElement('div');
  turn.style.cssText = 'flex-basis:100%;margin-block-end:-4px';
  // The switch says which surface it is, and the line of messages what the check found: these two are only read out.
  for (const node of [shown, found]) if (node) node.style.cssText = UNSEEN;
  if (found && check) {
    found.id ||= 'agility-surface-parity';
    check.querySelector('button')?.setAttribute('aria-describedby', found.id);
  }
  last.append(...[shown, found, check, publish].filter((node) => node !== null));
  const soft = isSoft(doc);
  if (soft) drawArrows(steps);
  nav.append(...(soft ? [steps, add] : [add, steps]).concat([tabs ?? null, more, turn, last]).filter((node) => !!node));
  /** @type {HTMLElement} */ (nav).style.display = 'contents';
  const brand = /** @type {HTMLElement | null} */ (header.firstElementChild);
  if (brand && brand !== nav) brand.style.cssText = `display:flex;align-items:center;min-block-size:${ROW_HEIGHT}`;
  const name = find('h1', header);
  if (name) name.style.cssText = 'font-size:0.875rem;font-weight:600;margin-inline-end:var(--word, 0)';
  Object.assign(header.style, { position: 'sticky', zIndex: '3', alignItems: 'center', justifyContent: 'flex-start',
    gap: '4px var(--apart, 1.25rem)', background: 'inherit', transition: 'border-color 120ms ease-out' });
  // The empty middle is after Redo, or in what the page says there.
  const lastTool = soft && add ? add : steps;
  if (steps) steps.style.gap = 'var(--gap, 0px)';
  if (lastTool) lastTool.style.marginInlineEnd = 'auto';
  if (said) Object.assign(said.style, { order: '0', background: 'inherit' });
  // Reset stands last in More, away from the rest.
  if (live) reset?.before(live);
  if (live) Object.assign(live.style, { display: 'block', inlineSize: 'fit-content' });
  if (reset) reset.style.cssText = 'display:grid;justify-content:start;margin-block-start:1.25rem';

  const small = () => Boolean(phone?.matches), web = () => (surfaces?.getAttribute('value') ?? 'web') === 'web';
  const alone = () => small() || Boolean(tight?.matches), root = doc.documentElement;
  /** Whether messages hang under the row. While a phone's text is open they stand beside Redo. */
  const under = () => small() ? soft || !root.hasAttribute('data-writing')
    : Boolean(large?.matches || (tight?.matches && !web()));
  /** Before `next` in the row, or last, with the focus it had. Drawn and Tab go the same way.
   * @param {Element | null | undefined} node @param {Element | null} next */
  const put = (node, next) => {
    if (!node || node === next || (node.parentElement === nav && node.nextElementSibling === next)) return;
    const at = /** @type {HTMLElement | null} */ (doc.activeElement);
    nav.insertBefore(node, next);
    if (at !== doc.activeElement && node.contains(at)) at?.focus({ preventScroll: true });
  };
  // Beside Redo, or under the row (said-hang.js). Tab follows where a button comes with the words, but the place stays
  // where it is while the focus is in it.
  const placeSaid = () => {
    if (!said || (said.parentElement === nav && said.contains(doc.activeElement))) return;
    if (small() || said.dataset.hang === 'offers') put(said, null);
    else if (lastTool?.nextElementSibling !== said) put(said, lastTool ? lastTool.nextElementSibling : tabs ?? last);
  };
  const fit = () => {
    header.style.padding = small() ? `6px ${EDGE} 4px` : `0.5rem ${EDGE}`;
    turn.style.display = small() && !soft ? '' : 'none';
    if (more) more.style.marginInline = small() ? 'auto var(--out)' : '';
    for (const item of /** @type {NodeListOf<HTMLElement>} */ (surfaces?.querySelectorAll('[value]') ?? [])) {
      item.style.paddingInline = small() ? '6px' : '';
    }
    const first = small() && steps && !soft ? steps : last, at = /** @type {HTMLElement | null} */ (doc.activeElement);
    put(turn, first);
    put(more, turn);
    const away = more && web() && (small() || Boolean(tight?.matches)), had = !!tabs && tabs.contains(at);
    if (away && tabs && tabs.parentElement === nav) (live ?? reset)?.before(tabs);
    else if (!away && tabs) {
      if (had && more && more.contains(at)) more.open = false;
      put(tabs, small() ? last.nextElementSibling : more ?? turn);
    }
    if (tabs) tabs.style.flexBasis = small() && !away ? '100%' : '';
    // What the page says is drawn before these, also while the focus keeps it last in the row.
    for (const node of [surfaces, more, last]) {
      if (node) node.style.order = small() || (away && node === surfaces) ? '' : '1';
    }
    // Undo stands under the name, and the next step ends at the page's edge, also where it needs a row of its own.
    last.style.marginInlineStart = small() ? 'auto' : '';
    if (steps) steps.style.marginInlineStart = small() ? soft ? '-8px' : 'var(--out)' : '';
    // Its words stand 40 px from the next group's, whatever its own edge takes.
    if (surfaces) surfaces.style.margin = away ? '0 0 0.75rem' : '0 -3px';
    const to = away ? /** @type {HTMLElement | null} */ (more.querySelector('button')) : at;
    if (had) to?.focus({ preventScroll: true });
    if (check) check.style.marginInlineEnd = alone() ? 'var(--out)' : '';
    said?.toggleAttribute('data-own', under());
    redraw?.();
    placeSaid();
    weigh();
  };
  const weigh = showNextStep({ doc, header, check, group: publish, alone });
  fit();
  for (const width of [phone, large, tight]) width?.addEventListener?.('change', fit);
  if (win?.MutationObserver) {
    if (surfaces) new win.MutationObserver(fit).observe(surfaces, { attributeFilter: ['value'] });
    if (said) new win.MutationObserver(placeSaid).observe(said, { attributeFilter: ['data-hang'] });
    if (said) {
      new win.MutationObserver(() => { said.toggleAttribute('data-own', under()); })
        .observe(root, { attributeFilter: ['data-writing'] });
    }
  }
  said?.addEventListener('focusout', () => { win?.setTimeout(placeSaid); });
  if (said) hangWhatIsLong({ doc, said });
  keepRowInView({ doc, header, bar, steps, said, small });
}
