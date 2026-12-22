// Dragging files from the computer into the editor as Chrome gets them from the desktop, and pasting a picture.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EDITOR, until } from './dev-editor-tab.mjs';
import { query } from './photo-tab.mjs';

export const MARK = '[data-slot=agility-drop-mark]';
export const block = (/** @type {string} */ id) => `[data-slot=agility-canvas] [data-block-id="${id}"]`;

/** @param {import('node:test').TestContext} t @param {any} tab from openPhotoTab */
export async function dragger(t, { send, evaluate }) {
  const dir = await mkdtemp(join(tmpdir(), 'agility-drag-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  /** @type {any} */ let data, point;
  const event = (/** @type {string} */ type) => send('Input.dispatchDragEvent', { type, ...point, data });
  return {
    /** Holds files, or a link from another page, over a place: a part of an element's width and height.
     * @param {[string, Buffer][] | string} what @param {string} selector @param {number} [x] @param {number} [y]
     * @param {boolean} [marked] whether the mark is waited for: a box that takes the drop itself has none */
    async over(what, selector, x = 0.5, y = 0.5, marked = true) {
      data = { items: [], files: [], dragOperationsMask: 1 };
      // A link dragged from a page comes as an address and as words.
      if (typeof what === 'string') data.items.push({ mimeType: 'text/uri-list', data: what },
        { mimeType: 'text/plain', data: what });
      else {
        for (const [name, bytes] of what) {
          await writeFile(join(dir, name), bytes);
          data.files.push(join(dir, name));
        }
      }
      point = await evaluate(`(() => {
        const node = ${query(selector)};
        node.scrollIntoView({ block: 'center' });
        const box = node.getBoundingClientRect();
        return { x: Math.max(3, box.left + box.width * ${x}),
          y: Math.min(innerHeight - 3, box.top + box.height * ${y}) };
      })()`);
      // Chrome knows where a frame lets the pointer through once the page has been drawn. A hand is never faster.
      const drawn = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      await drawn();
      await event('dragEnter');
      await drawn();
      await event('dragOver');
      if (!marked) return null;
      await until(() => evaluate(`Boolean(${query(MARK)})`), 'the mark').catch(async (error) => {
        console.log('DIAG', selector, JSON.stringify(point), await evaluate(`(() => {
          const at = document.elementFromPoint(${point.x}, ${point.y});
          return [at?.outerHTML.slice(0, 260), JSON.stringify(window.seen ?? [])].join(' | '); })()`));
        throw error;
      });
      return evaluate(`(() => { const mark = ${query(MARK)}; return [mark.dataset.does, mark.textContent]; })()`);
    },
    drop: () => event('drop'),
    /** Takes the file away again. Chrome's tools send the page no event for it, so the mark must go by itself. */
    leave: () => event('dragCancel'),
    /** What the editor says at the bottom of the canvas. */
    note: () => evaluate(`document.querySelector('[data-slot=agility-key-note]')?.textContent ?? ''`),
    /** Pastes a picture, as after a screenshot. @param {Buffer} png */
    async paste(png) {
      const { origin } = new URL(await evaluate('location.href'));
      await send('Browser.grantPermissions',
        { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
      await send('Page.bringToFront');
      await evaluate(`(async () => {
        const blob = await (await fetch('data:image/png;base64,${png.toString('base64')}')).blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      })()`);
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', commands: ['Paste'] });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV' });
    },
    ids: () => evaluate(`${EDITOR}.section.blocks.map(({ id }) => id)`),
    /** Pages the browser opened for a file or an address. */
    async opened() {
      const { targetInfos } = await send('Target.getTargets');
      return targetInfos.filter((/** @type {any} */ { url }) => /^file:|example\.org/.test(url)).length;
    },
  };
}

/** Edits the heading and holds that save until `window.release()`. @param {(js: string) => Promise<any>} evaluate */
export async function holdSave(evaluate) {
  await evaluate(`(() => {
    const send = window.fetch;
    window.fetch = async (to, init) => {
      if (to === '/api/draft' && init?.method === 'PUT' && !window.release) {
        await new Promise((go) => { window.release = go; });
      }
      return send(to, init);
    };
    ${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Held' } });
  })()`);
  await until(() => evaluate(`Boolean(window.release) && ${EDITOR}.getAttribute('draft-saving') === 'save'`),
    'the held save');
}
