// Someone writing in a paragraph with bold, italic and links, without a browser. The keys, letters, composed letters
// and pastes are sent as a browser sends them: `beforeinput` first, and the words are only put in by the "browser"
// where the page doesn't say that it does it itself. How a real one does it is tried in Chrome, on GitHub.
import { editOf } from '../src/canvas/kept-text.js';
import { draw, mouse, placeOf } from './drawn-page.mjs';
import { initialPage } from './field-flow-service.mjs';
import { asks, own, quiet, view } from './held-saves.mjs';

const { document } = view;
export const HREF = 'https://example.org/book';
export const bold = { type: 'bold' }, italic = { type: 'italic' }, link = { type: 'link', href: HREF };
export const run = (/** @type {string} */ text, /** @type {any[]} */ ...marks) => ({ type: 'text', text, marks });
export const doc = (/** @type {any[]} */ ...content) => ({ blocks: [{ type: 'paragraph', content }] });
/** "One two three four five", with a mark on each word between. */
export const MIXED = () => doc(run('One '), run('two', italic), run(' three '), run('four', link), run(' '),
  run('five', bold));

/** A page whose second paragraph has these words: a string, or a document. @param {any} words */
export function pageWith(words) {
  const section = /** @type {any} */ (initialPage().sections[0]);
  section.blocks[1] = { id: 'p1', type: 'paragraph', ...(typeof words === 'string' ? { text: words }
    : { content: words }) };
  return section;
}

/** @param {any} t @param {any} words @param {{ app?: boolean, draws?: boolean }} [how] `app`: one that is asked about
 * each step */
export async function writing(t, words, { app = false, draws = false } = {}) {
  const section = pageWith(words);
  const me = app ? await asks(t) : await own(t, [], /** @type {any} */ ({ section }));
  const { editor } = me;
  if (app) Object.assign(editor, { section });
  const { getComputedStyle } = view;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  if (draws) draw(view, canvas);
  const hand = mouse(view, quiet);
  const box = () => /** @type {any} */ (canvas.querySelector('[data-slot=agility-text]'));
  const node = (id = 'p1') => canvas.querySelector(`[data-block-id="${id}"]`);
  const fire = (/** @type {any} */ at, /** @type {string} */ type, /** @type {any} */ how) =>
    at.dispatchEvent(new view.InputEvent(type, { bubbles: true, cancelable: type === 'beforeinput', ...how }));
  /** What the browser does to the words by itself, in the box it has for them. */
  const put = (/** @type {string} */ inputType, /** @type {string | null} */ data, from = 0, to = 0) => {
    const at = box();
    if (!at || document.activeElement !== at || at.readOnly) return;
    const how = { inputType, data };
    if (!fire(at, 'beforeinput', how)) return;
    at.setRangeText(data ?? '', from, to, 'end');
    fire(at, 'input', how);
  };
  const block = (id = 'p1') => editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  return { ...me, editor, canvas, hand, box, node, block,
    /** What a paragraph is stored as: its plain words, or the content of its document. */
    stored: (id = 'p1') => {
      const { text, content } = block(id), held = text ?? content;
      return typeof held === 'string' ? held : held.blocks[0].content;
    },
    async open(at = undefined, to = at, id = 'p1') {
      editor.focusBlock(id);
      await quiet();
      await me.key('Enter');
      if (at !== undefined) await select(at, to);
    },
    select,
    click: (/** @type {number} */ letter) =>
      hand.click(box() ?? node().firstElementChild, placeOf(canvas, 'p1', letter)),
    async type(/** @type {string} */ letters) {
      for (const letter of letters) {
        const at = box();
        put(letter === '\n' ? 'insertLineBreak' : 'insertText', letter, at?.selectionStart, at?.selectionEnd);
        await quiet();
      }
    },
    /** Backspace, as the browser does it after the key. */
    async erase() {
      const at = box();
      await me.key('Backspace');
      const { selectionStart: from, selectionEnd: to } = at;
      if (at === box()) put('deleteContentBackward', null, from === to ? Math.max(0, from - 1) : from, to);
      await quiet();
    },
    /** Cmd and a letter. */
    mod: (/** @type {string} */ letter, more = {}) => me.key(letter, { metaKey: true, ...more }),
    /** A letter that takes several keys. `stages`: how it looks on the way. */
    async compose(/** @type {string[]} */ ...stages) {
      const at = box(), sel = document.getSelection(), event = (/** @type {string} */ type, data = '') =>
        at.dispatchEvent(new view.CompositionEvent(type, { bubbles: true, data }));
      event('compositionstart');
      if (at.localName === 'textarea') {
        const from = at.selectionStart;
        let to = at.selectionEnd;
        for (const words of stages) {
          at.setRangeText(words, from, to, 'end');
          to = from + words.length;
          fire(at, 'input', { inputType: 'insertCompositionText', data: words, isComposing: true });
        }
      } else {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        let on = /** @type {any} */ (range.startContainer), from = range.startOffset;
        if (on.nodeType !== 3) {
          on.insertBefore(document.createTextNode(''), on.childNodes[from] ?? null);
          on = on.childNodes[from];
          from = 0;
        }
        let long = 0;
        for (const words of stages) {
          fire(at, 'beforeinput', { inputType: 'insertCompositionText', data: words, isComposing: true,
            cancelable: false });
          on.data = on.data.slice(0, from) + words + on.data.slice(from + long);
          long = words.length;
          sel.collapse(on, from + long);
          fire(at, 'input', { inputType: 'insertCompositionText', data: words, isComposing: true });
        }
      }
      await quiet();
      event('compositionend', stages.at(-1));
      // The box reads it a turn later: some browsers put the last letter in after this.
      await new Promise((done) => { setTimeout(done, 5); });
      await quiet();
    },
    async paste(/** @type {string} */ plain, html = '') {
      const ev = clip('paste', { 'text/plain': plain, 'text/html': html }), at = box();
      if (at.dispatchEvent(ev)) put('insertFromPaste', plain, at.selectionStart, at.selectionEnd);
      await quiet();
    },
    /** Copy or cut. @param {'copy' | 'cut'} type @returns {Promise<Record<string, string>>} */
    async take(type) {
      const ev = /** @type {any} */ (clip(type, {}));
      box().dispatchEvent(ev);
      await quiet();
      return ev.held;
    },
    /** What the small line by the words is given. */
    formats: () => /** @type {any} */ (editOf(box()))?.marks?.formats,
    place: () => { const at = box(); return at && [at.value, at.selectionStart, at.selectionEnd]; },
    /** What is drawn in the open box, tag by tag. */
    drawn: () => [...box().querySelectorAll('*')].filter((each) => each.localName !== 'br')
      .map((each) => `${each.localName}:${each.textContent}`),
    said: () => [...document.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join('\n') };

  async function select(/** @type {number} */ from, to = from) {
    const at = box();
    at.setSelectionRange(from, to);
    document.dispatchEvent(new view.Event('selectionchange'));
    await quiet();
  }
}

/** @param {string} type @param {Record<string, string>} held */
function clip(type, held) {
  const ev = new view.Event(type, { bubbles: true, cancelable: true });
  return Object.assign(ev, { held, clipboardData: { files: [], types: Object.keys(held).filter((key) => held[key]),
    getData: (/** @type {string} */ key) => held[key] ?? '',
    setData: (/** @type {string} */ key, /** @type {string} */ value) => { held[key] = value; } } });
}
