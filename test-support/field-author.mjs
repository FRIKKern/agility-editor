// An author at the editor's own page in real Chrome, for the tests of filled blocks: selects, names fields, writes, and
// presses Check page. Set AGILITY_EVIDENCE_DIR for the pictures.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prove } from '../scripts/dev.mjs';
import { PAINT } from '../scripts/lib/keyboard-journey.mjs';
import { keyboard } from './dev-editor-tab.mjs';
import { lookTab, query, until } from './look-tab.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
export const EDITOR = query('bp-agility');
const READY = `${EDITOR}?.readOnly === false && !!customElements.get('ui-select')`;
export const PANEL = '#field-binding', BOX = `${PANEL} [data-slot=agility-field-words] textarea`;
const BUTTON = (label) => `${PANEL} ui-button[aria-label="${label}"] [data-slot=button]`;
export const SHOW = '[data-slot=agility-block-inspector] ui-button[aria-label="Show document field"]:not([hidden])'
  + ' [data-slot=button]';
export const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Harbour notes' },
  { id: 'lead', type: 'paragraph', tone: 'lead', text: 'The first boats leave at six.' },
  { id: 'quote', type: 'quote', text: 'The sea sets the clock.', attribution: 'Ada' },
  { id: 'coat', type: 'callout', title: 'Cold mornings', text: 'Bring a coat.' },
  { id: 'boats', type: 'action', label: 'Back to the top', href: '#' },
].map((block, i) => ({ ...block, wide: [i + 1, 1, i + 2, 13], compact: [i + 1, 1, i + 2, 9] }));
/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} theme */
export async function author(t, width, theme, blocks = /** @type {any[]} */ (PAGE)) {
  /** @type {any} */ let proof;
  const look = await lookTab(t, blocks, undefined, { prove: async (...args) => (proof = await prove(...args)) });
  const { evaluate, send, view, open, click } = look, { press } = keyboard(look);
  await view(width, theme, 900);
  await open('/', READY, theme);
  const origin = await evaluate('location.origin');
  const draft = async () => (await fetch(`${origin}/api/draft`)).json();
  const live = async () => (await fetch(`${origin}/live`)).text();
  const saved = () => until(() => evaluate(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`),
    Boolean);
  const into = async (selector) => {
    await until(() => evaluate(`${query(selector)}?.closest('[hidden],[disabled]') === null`), Boolean);
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await evaluate(PAINT);
  };
  const push = async (label) => {
    await saved();
    await into(BUTTON(label));
    await click(BUTTON(label));
  };
  const type = async (selector, text) => {
    await into(selector);
    await evaluate(`(${query(selector)}.focus(), ${query(selector)}.select())`);
    await send('Input.insertText', { text });
  };
  // Two real presses where the block's words are, as a mouse sends them, once it is selected and still.
  const doubleClick = async (id) => {
    const at = `document.querySelector('[data-block-id=${id}]').firstElementChild`;
    await evaluate(`(${EDITOR}.focusBlock('${id}'), ${at}.scrollIntoView({ block: 'center' }), true)`);
    await evaluate(PAINT);
    const { x, y } = await evaluate(`(() => { const r = document.createRange();
      r.selectNodeContents(${at}); const b = r.getBoundingClientRect();
      return { x: b.left + b.width / 3, y: b.top + b.height / 2 }; })()`);
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
    }
    await evaluate(PAINT);
    return evaluate(`document.activeElement.getAttribute('aria-label')`);
  };
  return {
    ...look, doubleClick, press, draft, live, saved, push, type, into, proof: () => proof,
    box: () => evaluate(`(() => { const box = ${query(BOX)};
      return { value: box.value, name: box.getAttribute('aria-label'), focused: document.activeElement === box,
        note: box.closest('ui-field').querySelector('ui-field-description').textContent }; })()`),
    select: (id) => evaluate(`(${EDITOR}.select(['${id}']), true)`),
    async create(name, title) {
      await type(`${PANEL} input[aria-label="Field name"]`, name);
      await type(`${PANEL} input[aria-label="Field title"]`, title);
      await push('Add field and fill this block');
      await until(draft, (now) => now?.fields?.some((field) => field.name === name));
      await saved();
    },
    async shot(name, selector = undefined) {
      if (!EVIDENCE) return;
      await mkdir(EVIDENCE, { recursive: true });
      if (selector) await into(selector);
      await evaluate(PAINT);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(EVIDENCE, `${name}-${width}-${theme}.png`), Buffer.from(data, 'base64'));
    },
    async check() {
      await saved();
      await into('#check [data-slot=button]');
      await click('#check [data-slot=button]');
      const state = await until(() => evaluate(`${query('#proof-state')}.textContent`),
        (words) => /^(Clean|Blocked|Couldn)/.test(words ?? ''));
      return { state, summary: await evaluate(`${query('#proof-summary')}.innerText`) };
    },
  };
}
