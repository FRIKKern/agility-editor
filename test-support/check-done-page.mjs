// A long article in a tab for the test of Check page's answer (scripts/dev-check-done.test.mjs): the press, an answer
// that waits until it is told to come, and what the page then shows and says.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHECK, EDITOR, PAINT } from '../scripts/lib/keyboard-journey.mjs';
import { keyboard } from './dev-editor-tab.mjs';
import { longArticle } from './long-article.mjs';
import { lookTab, query, until } from './look-tab.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const BLOCK = '[data-block-id="p5-3"]';
export const WORD = "document.getElementById('proof-state').textContent";
/** What a screen reader is given: the result's words, and whether its region was live, and what the bar reads out. */
const RECORDER = `window.said = []; new MutationObserver((changes) => {
  const region = document.getElementById('proof-status'), now = region.innerText.trim();
  if (now !== window.last) said.push(['result', now, region.getAttribute('aria-live') !== 'off']);
  window.last = now;
  for (const { target, addedNodes } of changes) if (target.dataset?.slot === 'agility-said-aloud') {
    for (const node of addedNodes) said.push(['bar', node.textContent, true]);
  }
}).observe(document.body, { subtree: true, childList: true, characterData: true })`;
export const STATE = `(() => { const at = document.activeElement, button = ${query(CHECK)};
  // In the row at the top, which stays while the page scrolls.
  const box = (node) => { const r = node.getBoundingClientRect();
    const { top } = node.closest('.top').getBoundingClientRect();
    return [r.left, r.top - top, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  // The words the bar draws in a part of it, else ''.
  const drawn = (slot) => { const node = document.querySelector('[data-slot=agility-said] [data-slot=' + slot + ']');
    return node?.getBoundingClientRect().width > 9 && node.textContent ? node.dataset.said ?? node.textContent : ''; };
  const bar = ${query('[data-slot=agility-said-line]')}.getBoundingClientRect();
  const result = document.getElementById('proof-status');
  return { y: Math.round(scrollY), chosen: document.querySelector('bp-agility').selected.join(),
    caret: at.selectionStart ?? null, focus: at.id || at.dataset.slot || at.dataset.blockId || at.localName,
    label: button.textContent, check: box(button), more: box(${query('#more button')}),
    whole: button.scrollWidth <= button.clientWidth, drawn: drawn('agility-check-done'),
    note: ${query('[data-slot=agility-check-done]')}?.textContent ?? '', hint: drawn('agility-key-note'),
    inWindow: bar.top >= 0 && bar.bottom <= innerHeight, found: drawn('agility-found'),
    words: Math.round(${query(BLOCK)}.getBoundingClientRect().top),
    live: result.getAttribute('aria-live'), result: Math.round(result.getBoundingClientRect().top) }; })()`;

/** A check's answer without the check: it passes, finds one thing, or fails. @param {'pass' | 'finds' | 'fails'} what
 * @param {any} draft */
export function answerOf(what, { section, rev }) {
  if (what === 'fails') throw new Error('No.');
  const { id: blockId } = section.blocks.find((/** @type {any} */ block) => block.type === 'heading');
  const findings = what === 'pass' ? [] : [{ law: 'skipped-heading-level', blockId, level: 3, previous: 1 }];
  const laws = findings.map(({ law }) => ({ id: law, status: 'fail', measured: 1 }));
  return { bundle: { rev, laws, status: laws.length ? 'fail' : 'pass',
    diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) }, findings };
}

/** A long article in a tab, and what the tests do to it.
 * @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} theme
 * @param {number} text @param {Function} [proof] */
export async function article(t, width, theme, text, proof) {
  const { blocks, layout: { frames } } = longArticle(6);
  const list = /** @type {any} */ (blocks.map((block) => ({ ...block, wide: frames.wide.places[block.id].area,
    compact: frames.compact.places[block.id].area })));
  const look = await lookTab(t, list, undefined, { prove: proof, mouse: true });
  const { evaluate, send } = look, { press } = keyboard(look), height = width === 390 ? 844 : 900;
  await look.view(width, theme, height);
  await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
  const still = async () => { for (let i = 0; i < 4; i++) await evaluate(PAINT); };
  /** Presses Check page from the keyboard. With `stand`, what the author does first, the page stays where that left it.
   * @param {string} [stand] */
  const check = async (stand) => {
    if (stand) await evaluate(stand);
    await evaluate(`${query(CHECK)}.focus({ preventScroll: ${!!stand} })`);
    await still();
    const before = await evaluate(STATE);
    await press('Enter');
    await until(() => evaluate(WORD), (state) => state === 'Checking');
    return before;
  };
  return {
    look, evaluate, send, press, height, still, check,
    /** Opens the page and presses Check page. The answer waits for `answered`; without a proof it is refused. */
    async start(/** @type {string} */ stand = undefined) {
      await look.open('/', `${EDITOR}?.readOnly === false`, theme);
      await evaluate(`{ const real = fetch, go = new Promise((done) => { window.__answer = done; });
        window.fetch = async (path, init) => { if (!String(path).includes('/api/proof')) return real(path, init);
          const answer = ${proof ? 'await real(path, init)' : `new Response('{"error":"No."}', { status: 500 })`};
          await go; return answer; }; }`);
      await evaluate(RECORDER);
      return check(stand);
    },
    async answered() {
      await evaluate('window.__answer()');
      await until(() => evaluate(WORD), (state) => state && !/^(Checking|Not checked)/.test(state));
      await still();
      return evaluate(STATE);
    },
    async wheel(/** @type {number} */ deltaY) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: width / 2, y: height / 2, deltaX: 0, deltaY });
      await still();
    },
    /** Opens a paragraph's words. */
    async write() {
      await evaluate(`${EDITOR}.focusBlock('p5-3')`);
      await press('Enter');
      await until(() => evaluate("!!document.activeElement.closest('[data-slot=agility-text]')"), Boolean);
      await still();
    },
    async shot(/** @type {string} */ name) {
      if (!DIR) return;
      await mkdir(DIR, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `check-done-${name}-${width}-${text}-${theme}.png`), Buffer.from(data, 'base64'));
    },
  };
}
