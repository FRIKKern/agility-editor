// The standalone page's header. Publishing is one pair, Check page then Publish request, and Reset waits in More so
// it never sits beside them. Undo and Redo stay in the editor's own bar, over the canvas they change.
import { besideCheckPage } from './bar.js';
import { headerRoom } from './header-room.js';
import { mountPinnedTools } from './pinned-tools.js';

// UI SDK draws popover triggers smaller than BarkUI buttons and gives them rounded corners. The page's nav gives
// its triggers the button's size and stepped clip. The standalone stylesheet applies the clip and focus ring.
const TRIGGER = {
  height: 'calc(var(--ui-spacing)*9)', paddingInline: 'calc(var(--ui-spacing)*3.5)',
  gap: 'calc(var(--ui-spacing)*2)', fontSize: '0.875rem', lineHeight: '1',
};
const CORNER = `polygon(
  0 var(--c), var(--s) var(--c), var(--s) var(--s), var(--c) var(--s), var(--c) 0,
  var(--fc) 0, var(--fc) var(--s), var(--fs) var(--s), var(--fs) var(--c), 100% var(--c),
  100% var(--fc), var(--fs) var(--fc), var(--fs) var(--fs), var(--fc) var(--fs), var(--fc) 100%,
  var(--c) 100%, var(--c) var(--fs), var(--s) var(--fs), var(--s) var(--fc), 0 var(--fc)
)`;
// The summary lines start a row under the controls, whose empty break they pull back over, so the two stack as one
// paragraph. Both start at the row's top, so the status line sits on the summary's first line.
const SUMMARY = { alignSelf: 'flex-start', order: '1', margin: '-0.75rem 0 0' };
const LINES = '[data-slot=agility-surface-parity], [data-slot=agility-surface-status]';
// Two lines while the window is under 1024 px wide (100vw, as the media width), none from there.
export const TWO_LINES_NARROW = 'max(0px, min(2lh, (1024px - 100vw) * 1000))';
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

/**
 * Lays out the page nav after its panels have joined it.
 * @param {{ doc: Document, editor: HTMLElement, nav: Element | null, inspector?: Element | null }} ctx
 */
export function mountHeader({ doc, editor, nav, inspector }) {
  if (!nav) return;
  headerRoom(doc);
  const check = doc.getElementById('check');
  const publish = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-publish]'));
  // Publish request follows Check page, its reason under it at the pair's start.
  if (check && publish) {
    check.after(publish);
    besideCheckPage(publish);
    // Beside Check page, not pushed to the row's end as in the editor's own bar. The column is the button's own width,
    // so More follows it with the nav's gap: a wider column left 55 px empty at 1024 to 1280.
    Object.assign(publish.style, {
      marginInlineStart: '0', justifyItems: 'start', gridTemplateColumns: 'max-content', rowGap: '0.125rem',
    });
    // The reason wraps under the button, in two lines at most, without changing the column width or pushing the other
    // controls down.
    const note = publish.querySelector('small');
    if (note) Object.assign(note.style, {
      contain: 'inline-size', justifySelf: 'stretch', lineHeight: '1.15', minBlockSize: '2lh',
    });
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
  const surfaces = /** @type {HTMLElement | null} */ (nav.querySelector('[data-slot=segmented-control]'));
  if (surfaces) surfaces.style.flexWrap = 'wrap';
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (nav.querySelectorAll(LINES))) {
    Object.assign(node.style, SUMMARY);
  }
  // The summary takes the row's room left of the status line and wraps inside it, so the status line never drops to a
  // row of its own. Under 1024 px the counts a check shows can take a second line, so it keeps room for two: a new
  // result never moves the canvas. Wider, the counts fit one row beside the status line and take no more room.
  // The rule is one expression, 2lh below 1024 px and 0 from there, so it holds in the layout a new window size
  // makes. A listener on the width set it a frame later, and everything under the header moved 24 px after a resize.
  const summary = /** @type {HTMLElement | null} */ (nav.querySelector('[data-slot=agility-surface-parity]'));
  if (summary) Object.assign(summary.style, { flex: '1 1 0', minInlineSize: '0', minBlockSize: TWO_LINES_NARROW });
  mountPinnedTools({ doc, editor, inspector });
}
