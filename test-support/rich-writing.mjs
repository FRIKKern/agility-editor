// A real Chrome on the dev page with the real shared editor, for the tests that write in a paragraph.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, keyboard, openEditor, until } from './dev-editor-tab.mjs';
import { paperEditorFile } from './paper-editor.mjs';

export const CTRL = 2, TEXT = 'document.querySelector(".ProseMirror")';
/** Where the caret is, counted in characters, and the selected words. */
export const caret = `(() => { const s = getSelection(), r = document.createRange(); r.setStart(${TEXT}, 0);
  r.setEnd(s.focusNode, s.focusOffset); return [r.toString().length, s.toString()]; })()`;

/** The dev page with `words` in its paragraph p1, and a writer's hands on it.
 * @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme
 * @param {string | object} words plain words, or the fields of a formatted paragraph
 * @param {(section: any) => void} [edit] changes the rest of the page */
export async function writing(t, width, scheme, words, edit) {
  process.env.AGILITY_PAPER_EDITOR = await paperEditorFile();
  const tab = await openEditor(t, width, scheme, (section) => {
    const block = section.blocks.find((each) => each.id === 'p1');
    delete block.text;
    Object.assign(block, typeof words === 'string' ? { text: words } : words);
    edit?.(section);
  }, process.env.AGILITY_EVIDENCE_DIR);
  const { press } = keyboard(tab), { evaluate, send } = tab;
  const ready = () => until(() => evaluate(`!!customElements.get('bp-paper-canvas')`), 'the shared editor');
  const type = async (words) => { for (const c of words) await press(c); await sleep(80); };
  const move = async (key, times, modifiers = 0) => {
    for (let i = 0; i < times; i++) await press(key, modifiers);
    await sleep(80);
  };
  /** Double-clicks just before character `at` of the paragraph's words. */
  const open = async (at) => {
    const place = await evaluate(`(() => {
      const p = document.querySelector('[data-block-id=p1] p');
      p.scrollIntoView({ block: 'center' });
      let left = ${at}, node = null;
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      while ((node = walk.nextNode()) && left > node.length) left -= node.length;
      const range = document.createRange();
      range.setStart(node, left);
      range.setEnd(node, left + 1);
      const r = range.getBoundingClientRect();
      return { x: r.left + 1, y: r.top + r.height / 2 };
    })()`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...place, button: 'left', clickCount });
    }
    // For 200 ms after it gets focus the editor's library undoes a caret moved to the very start (Home). A writer's
    // next key comes later than that.
    await sleep(300);
    assert.ok(await evaluate(`!!document.querySelector('[data-block-id=p1] [data-slot=agility-text]')`),
      'the text is open, in the shared editor or in the plain box');
  };
  const saved = async () => (await tab.draft()).section;
  const block = async (id = 'p1') => (await saved()).blocks.find((b) => b.id === id);
  /** Waits until these blocks are saved and the page has heard of it: until then it takes no edit, and a reload
   * would find older steps. @param {string} blocks as JSON */
  const settled = (blocks) => until(async () => {
    const { section, rev } = await tab.draft();
    return JSON.stringify(section.blocks) === blocks
      && await evaluate(`${EDITOR}.rev === '${rev}' && !${EDITOR}.readOnly`);
  }, 'the saved step');
  /** Pastes as the browser tells the page of it. @param {{ html?: string, text: string }} clip */
  const paste = async ({ html = '', text }) => {
    await evaluate(`(() => { const data = new DataTransfer();
      if (${JSON.stringify(html)}) data.setData('text/html', ${JSON.stringify(html)});
      data.setData('text/plain', ${JSON.stringify(text)});
      ${TEXT}.dispatchEvent(new ClipboardEvent('paste',
        { clipboardData: data, bubbles: true, cancelable: true })); })()`);
    await sleep(300);
  };
  /** Presses the middle of what `find` gives, by mouse. @param {string} find a JavaScript expression */
  const pressOn = async (find) => {
    const spot = await evaluate(`(() => { const el = ${find}; if (!el) return null;
      el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    assert.ok(spot, `there is something to press: ${find}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
    await sleep(120);
  };
  /** "+ Block", and Heading in it. */
  const addHeading = async () => {
    await pressOn(`document.querySelector('[data-slot=agility-block-popover] ui-popover-trigger button')`);
    const heading = `document.querySelector('[data-slot=agility-block-popover] '
      + '[data-template-id=heading] [data-slot=button]')`;
    await until(() => evaluate(`!!${heading}?.checkVisibility()`), 'the list of blocks');
    await pressOn(heading);
  };
  return { ...tab, settled, press, type, move, open, saved, block, loaded: ready, paste, pressOn, addHeading };
}
