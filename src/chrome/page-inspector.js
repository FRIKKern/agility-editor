// A field's words on the canvas. Only the inspector can apply them. The page, its history, the block's name and
// the handles all stay as they are. Returning to the stored words puts back the very nodes that were there.
import { buildAction } from '../canvas/action.js';
import { onceAFrame } from '../canvas/once-a-frame.js';
import { afterPress, textIn } from '../canvas/open-form.js';
import { buildHeading, buildProse } from '../canvas/prose.js';
import { measureNode } from '../canvas/reader-type.js';
import { startOnLine } from '../canvas/text-line.js';
import { canvasLabel } from '../model/block-name.js';
import { displayBlock } from '../model/bound-display.js';
import { createBlockInspector } from './block-inspector.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./block-inspector.js').Patch['set']} Changes */
/** @typedef {HTMLInputElement | HTMLTextAreaElement} Box */

const WORDS = new Set(['list-item', 'heading', 'text', 'label', 'caption', 'body', 'title', 'quote', 'attribution',
  'metricFigure', 'metricLabel']);
const CANVAS = '[data-slot=agility-canvas]', CHOSEN = '[data-slot=agility-block][data-selected]';

/** Draw just the words, using the canvas's type, direction, measure and list markers. Never build another image or
 * change where a press on a link goes. @param {Element} node @param {Block} block @param {Changes} set */
function picture(node, block, set) {
  const doc = node.ownerDocument, root = node.firstElementChild;
  if (!root || textIn(node)) return;
  if (root.localName === 'figure') {
    if (typeof set.caption !== 'string') return;
    const next = set.caption ? doc.createElement('figcaption') : null;
    if (next) {
      next.dir = 'auto';
      next.textContent = set.caption;
      measureNode(next, set.caption);
    }
    return { parent: root, before: root.querySelector('figcaption'), next };
  }
  const shown = { ...block, ...set }, article = node.parentElement.hasAttribute('data-article');
  const label = block.type === 'list' ? '' : canvasLabel(shown);
  const next = block.type === 'action' ? buildAction(doc, { ...shown, href: block.href }, label)
    : block.type === 'heading' ? buildHeading(doc, shown, label) : buildProse(doc, shown, label, undefined, article);
  if (root.localName !== next.localName) return;
  if (article && block.type === 'list') startOnLine(doc.createElement('div'), next);
  return { parent: node, before: root, next };
}

/** A normal letter changes only a text node and sometimes its measure. Child list changes wake the page's observers,
 * so leave those for real changes of shape, like adding a row, or emptying a caption.
 * @param {Element} before @param {Element} next @param {[Element, Element][]} runs */
function sameShape(before, next, runs) {
  if (before.isEqualNode(next)) return true;
  if (before.localName !== next.localName || before.childNodes.length !== next.childNodes.length) return false;
  if (before.childNodes.length === 1 && before.firstChild.nodeType === 3 && next.firstChild.nodeType === 3) {
    runs.push([before, next]);
    return true;
  }
  return before.childElementCount === before.childNodes.length && next.childElementCount === next.childNodes.length
    && before.cloneNode().isEqualNode(next.cloneNode())
    && [...before.children].every((child, i) => sameShape(child, next.children[i], runs));
}

/** @param {Element} line @param {string | null} style */
function measure(line, style) {
  if (line.getAttribute('style') === style) return;
  if (style === null) line.removeAttribute('style');
  else line.setAttribute('style', style);
}

/** @param {Element} node */
function drawing(node) {
  /** @type {Map<Element, () => void>} */ const back = new Map();
  const restore = () => {
    if (node.isConnected && !textIn(node)) for (const put of back.values()) put();
    back.clear();
  };
  return { node, restore,
    /** @param {NonNullable<ReturnType<typeof picture>>} part */
    show({ parent, before, next }) {
      /** @type {[Element, Element][]} */ const runs = [];
      if (before && next && sameShape(before, next, runs)) {
        for (const [line, made] of runs) {
          const text = line.firstChild, was = text.nodeValue, style = line.getAttribute('style');
          if (!back.has(line)) back.set(line, () => {
            if (line.firstChild !== text) return;
            text.nodeValue = was;
            measure(line, style);
          });
          text.nodeValue = made.textContent;
          measure(line, made.getAttribute('style'));
        }
        return;
      }
      // A different number of lines. Put aside the original, including any listeners and formatting.
      restore();
      const old = parent === node ? node.firstElementChild : parent.querySelector('figcaption');
      if (old && next) old.replaceWith(next);
      else if (next) parent.append(next);
      else old?.remove();
      back.set(parent, () => {
        if (next && next.parentNode !== parent) return;
        if (next && old) next.replaceWith(old);
        else if (next) next.remove();
        else if (old && !parent.querySelector('figcaption')) parent.append(old);
      });
    } };
}

// Only growth that takes a visible list under the sheet or out of the window moves the page. The first line stays
// clear of the bar. Never chase a list that the author already scrolled out of sight.
/** @param {Element} node @param {Element} panel */
function followList(node, panel) {
  const doc = panel.ownerDocument, win = doc.defaultView, aside = panel.closest('.inspector');
  if (!win?.ResizeObserver || !aside) return;
  let height = node.getBoundingClientRect().height;
  const size = new win.ResizeObserver(() => {
    if (!node.isConnected || !panel.contains(doc.activeElement)) return;
    const box = node.getBoundingClientRect(), growth = box.height - height;
    height = box.height;
    if (growth <= 0) return;
    const end = aside.hasAttribute('data-line') ? aside.getBoundingClientRect().top : win.innerHeight;
    if (box.bottom <= end || box.bottom - growth > end) return;
    const bar = parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0;
    const over = Math.min(box.bottom - end, box.top - bar);
    if (over > 0) win.scrollBy({ top: Math.ceil(over), behavior: 'instant' });
  });
  size.observe(node);
  return size;
}

/** @param {HTMLElement & { values?: Record<string, unknown>, fields?: import('../model/bound-display.js').FieldTitles
 * }} editor @param {Parameters<typeof createBlockInspector>[1]} options */
export function createPageInspector(editor, options) {
  const doc = editor.ownerDocument, win = doc.defaultView;
  /** @type {{ input: Box, block: Block, set: Changes, held?: boolean } | null} */ let draft = null;
  /** @type {ReturnType<typeof drawing> | null} */ let visible = null;
  /** @type {ResizeObserver | undefined} */ let size;
  const clear = () => {
    size?.disconnect();
    size = undefined;
    visible?.restore();
    visible = null;
  };
  const frames = onceAFrame(win, () => {
    // A press chooses another block before focus leaves the field. Even a frame queued by that choice must
    // leave the words (and the height of the block) where they were when the pointer went down.
    if (draft?.held) return;
    if (!draft || doc.activeElement !== draft.input || !panel.contains(draft.input)) return clear();
    const { block, set } = draft;
    const last = visible?.node;
    const node = last?.isConnected && last.matches(CHOSEN) ? last : editor.querySelector(`${CANVAS} > ${CHOSEN}`);
    // A finger on the margin clears selection but leaves focus in the field until the finger lifts.
    if (!node && last?.isConnected && last.getAttribute('data-block-id') === block.id) return holdPicture();
    if (node !== visible?.node) clear();
    if (!node || node.getAttribute('data-block-id') !== block.id) return clear();
    const part = block.type === 'list'
      ? picture(node, displayBlock({ ...block, ...set }, editor.values, editor.fields), {})
      : picture(node, displayBlock(block, editor.values, editor.fields), set);
    if (!part) return clear();
    if (!visible && block.type === 'list') size = followList(node, panel);
    visible ??= drawing(node);
    visible.show(part);
  });
  // A save can draw the page again without an input event. Under a press the picture stays only as long as
  // its block and field do. Never draw it on another block or page.
  const watch = win?.MutationObserver && new win.MutationObserver(() => {
    if (!draft) return;
    if (!draft.held) return frames.later();
    if (!visible?.node.isConnected || !draft.input.isConnected || !panel.contains(draft.input)
      || draft.input.closest('[hidden], [data-line]:not([data-open])')) end();
  });
  const end = () => {
    draft = null;
    watch?.disconnect();
    clear();
  };
  const watchCanvas = () => {
    watch?.disconnect();
    const canvas = editor.querySelector(CANVAS);
    if (canvas) watch?.observe(canvas, { childList: true });
  };
  const inspector = createBlockInspector(doc, { ...options,
    onDraft(block, set) {
      const input = /** @type {Box | null} */ (doc.activeElement);
      // A save or another selection can ask again what the field holds during the same press.
      if (draft?.held && block === draft.block && !panel.contains(input) && Object.keys(set).length) return;
      if (!block || !input || !panel.contains(input) || !WORDS.has(input.name)
        || input.closest('[hidden]')) return end();
      const changed = input.name === 'list-item' ? set.items : Object.keys(set).length;
      if (!changed || input.hasAttribute('data-invalid')) {
        draft = null;
        watch?.disconnect();
        if (visible) frames.later();
        return;
      }
      if (!draft || draft.held) watchCanvas();
      draft = { input, block, set };
      frames.later();
    } });
  const { panel } = inspector;
  panel.addEventListener('focusout', ({ target }) => {
    if (draft && !draft.held && target === draft.input && doc.activeElement !== target) holdPicture();
  });
  function holdPicture() {
    const canvas = editor.querySelector(CANVAS), leaving = draft;
    const leave = () => {
      if (draft !== leaving) return;
      if (doc.activeElement !== leaving.input) return end();
      leaving.held = false;
      watchCanvas();
      frames.later();
    };
    if (!visible || !canvas || !afterPress(canvas, leave, 'words')) return end();
    leaving.held = true;
    // Use the canvas's release queue for clicks, drags, cancellation and lost releases. While waiting, also
    // notice a closed or removed panel, even if the pointer never comes back.
    for (let at = /** @type {HTMLElement} */ (leaving.input); at; at = at.parentElement) {
      watch?.observe(at, { childList: true, attributeFilter: ['hidden', 'data-open'] });
    }
  }
  return inspector;
}
