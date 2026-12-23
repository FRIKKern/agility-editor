// The page the standalone editor makes under the canvas, over the real editor (panel-page.mjs): Proof with index.html's
// own markup, Fill from a field, History and Go to Check page, each as src/element/standalone.js mounts it.
import { readFileSync } from 'node:fs';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountCheckSkip } from '../src/chrome/check-skip.js';
import { createFieldLedger } from '../src/chrome/field-ledger.js';
import { mountStandaloneHistory } from '../src/chrome/standalone-history.js';
import { mountStandaloneProof } from '../src/chrome/standalone-proof.js';
import { panelPage } from './panel-page.mjs';

const PAGE = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

/** @param {import('node:test').TestContext} t @param {Record<string, object>} [set] what a block has, by its id
 * @param {import('../src/chrome/standalone-proof.js').ShowIssue} [show] what Show in Proof does */
export function wholePage(t, set, show = () => {}) {
  const i = panelPage(t, set), { doc, editor } = i, main = /** @type {Element} */ (doc.querySelector('main'));
  const real = new DOMParser().parseFromString(PAGE, 'text/html');
  const own = (/** @type {string} */ at) => /** @type {HTMLElement} */ (doc.importNode(real.querySelector(at), true));
  const check = own('#check'), details = own('.details');
  check.removeAttribute('disabled');
  main.prepend(check);
  main.append(details);
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  mountCheckSkip(doc, aside);
  const binding = mountBindingPanel(editor, details, { fields: [
    { name: 'intro', title: 'Intro', type: 'text' },
    { name: 'words', title: 'Words', type: 'portableDoc' }, { name: 'line', title: 'Line', type: 'string' }] });
  const proof = mountStandaloneProof(doc, show);
  const history = mountStandaloneHistory(editor, createFieldLedger());
  history?.sync(false);
  editor.addEventListener('bp-agility:ops', () => history?.sync(false));
  const part = (/** @type {string} */ at) => /** @type {HTMLElement} */ (doc.querySelector(at));
  return { ...i, check, aside, details, proof, binding, main, parts: {
    panel: aside, proof: part('.panel:has(> #proof-status)'), fill: part('#field-binding'),
    history: part('[data-slot=agility-history-panel]') } };
}
