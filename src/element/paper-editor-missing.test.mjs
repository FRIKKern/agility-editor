// With no shared editor the canvas edits exactly as it did before it: refused by the network, a broken file, or slow.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { paperEditorBytes, SHA256, withPaperEditor } from '../../scripts/lib/paper-editor.mjs';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage } from '../../test-support/paper-editor.mjs';
import { loadPaperEditor, paperState } from '../canvas/paper-editor.js';
import { portableParagraph } from '../model/paragraph-runs.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

async function page(html) {
  const { window } = new JSDOM(html, { url: 'http://localhost/' });
  if (window.document.readyState !== 'complete') await new Promise((done) => window.addEventListener('load', done));
  loadPaperEditor(window.document);
  await sleep(10);
  const script = window.document.querySelector('script');
  return { window, script, state: () => paperState(window.document) };
}
const NAMED = '<!doctype html><meta name="agility-paper-editor" content="/e/1.js" data-integrity="sha256-x"><main>';

test('the script is fetched once, after the page, by the address and hash the page names', async () => {
  const { window, script, state } = await page(NAMED);
  assert.deepEqual([script.src, script.integrity ?? script.getAttribute('integrity')],
    ['http://localhost/e/1.js', 'sha256-x']);
  assert.equal(window.BP_PAPER_EDITOR_NO_INJECT, true);
  loadPaperEditor(window.document);
  assert.equal(window.document.querySelectorAll('script').length, 1);
  assert.equal(state(), 'loading', 'a slow file is still loading');
});

test('a refused file and a broken one leave the plain box; a page that names none fetches none', async () => {
  const refused = await page(NAMED), broken = await page(NAMED), none = await page('<!doctype html><main>');
  refused.script.dispatchEvent(new refused.window.Event('error'));
  broken.script.dispatchEvent(new broken.window.Event('load'));
  assert.deepEqual([refused.state(), broken.state(), none.state()], ['failed', 'failed', 'none']);
  assert.equal(none.script, null);
});

test('after a failed load, plain and formatted paragraphs behave as before the editor', async (t) => {
  const { window, document, script } = await paperPage();
  script.dispatchEvent(new window.Event('error'));
  const el = /** @type {any} */ (document.createElement('bp-agility')), section = startPage(), asked = [];
  section.blocks.push({ id: 'rich', type: 'paragraph', content: portableParagraph([{ text: 'Soft', italic: true }]) });
  document.querySelector('main').append(el);
  t.after(() => el.remove());
  el.section = section;
  el.addEventListener('bp-agility:edit-block', (ev) => asked.push(ev.detail.id));
  const enter = () => document.activeElement.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  el.focusBlock('p1');
  enter();
  const box = el.querySelector('[data-slot="agility-text"]');
  assert.equal(box.localName, 'textarea');
  box.value = 'New words';
  box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(el.section.blocks[1].text, 'New words');
  el.focusBlock('rich');
  enter();
  assert.deepEqual(asked, ['rich'], 'the separate paragraph box is asked, as before');
  assert.equal(el.querySelector('[data-slot="agility-text"]'), null);
});

test('only the pinned bytes are served, at an address that holds their hash', () => {
  assert.throws(() => paperEditorBytes(Buffer.from('other')), /has hash .* not/);
  const body = Buffer.from('x'), hash = '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881';
  const paper = paperEditorBytes(body, hash);
  assert.equal(paper.path, `/paper-editor/${hash}.js`);
  assert.notEqual(hash, SHA256);
  assert.equal(withPaperEditor('<head></head>', null), '<head></head>');
  assert.match(withPaperEditor('<head></head>', paper), new RegExp(`content="${paper.path}" data-integrity="sha256-`));
});
