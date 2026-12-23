// What Copy my edit takes that isn't in the page: every word, after the place it belongs to, as plain text.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { holdForm } from '../canvas/open-form.js';
import { portableParagraph } from '../model/paragraph-runs.js';
import { fieldsSaid } from './fields-said.js';
import { heldWords } from './held-words.js';
import { mountConflict } from './standalone-conflict.js';
import { HOLDS_WHAT } from './standalone-save-state.js';
import { heldText } from './unsaved-words.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const page = (/** @type {string} */ words) => ({ type: 'section', id: 's', blocks: [
  { id: 'h', type: 'heading', level: 1, heading: 'Lamp notes' }, { id: 'p', type: 'paragraph', text: words }] });

function open() {
  const { window } = new JSDOM('<p id="draft-error"></p><ui-button id="retry-save"></ui-button><main>'
    + '<div data-slot="agility-canvas"><div data-block-id="h"></div><div data-block-id="p"></div></div></main>');
  const doc = window.document, copied = [];
  Object.defineProperty(window.navigator, 'clipboard',
    { value: { writeText: async (text) => { copied.push(text); } } });
  const el = /** @type {any} */ (Object.assign(doc.querySelector('main'), { section: page('Mine.') }));
  const conflict = mountConflict(el, doc.getElementById('retry-save'), { load: async () => undefined,
    saved: () => /** @type {any} */ ({ section: page('Old.'), rev: '1' }) });
  conflict.sync(true, false);
  const canvas = doc.querySelector('[data-slot=agility-canvas]');
  return { window, doc, el, copied, canvas,
    form: (words, address = '') => holdForm(canvas, /** @type {any} */ ({ form: doc.createElement('div'),
      words: () => ({ id: 'p', words, address }) })),
    async copy() {
      doc.getElementById('copy-edit').dispatchEvent(new window.Event('action'));
      await setImmediate();
      return doc.querySelector('[data-slot=agility-conflict] [role=status]').textContent;
    } };
}

test('the open form, its unused address, a field and a refused text come last, each after its place', async () => {
  const { doc, el, canvas, copied, form, copy } = open();
  el[HOLDS_WHAT] = () => ({ words: true });
  form(portableParagraph([{ text: 'Mine, and ' }, { text: 'more', href: 'https://example.org/a' }]), 'example.org/b');
  fieldsSaid(el).holds(() => [{ where: 'Heading “Lamp notes”, Link target', words: 'opening hours' }]);
  const box = doc.createElement('textarea');
  box.dataset.slot = 'agility-text';
  box.value = 'Lamp notes, refused';
  canvas.firstElementChild.append(box);
  equal(await copy(), 'Copied.', 'nothing is left out, so nothing is said to be');
  deepEqual(copied, [['Mine.', 'Not on the page yet:',
    'Heading “Lamp notes”, open text:\nLamp notes, refused',
    'Paragraph “Mine”, Edit paragraph:\nMine, and more (https://example.org/a)',
    'Paragraph “Mine”, Link URL:\nexample.org/b',
    'Heading “Lamp notes”, Link target:\nopening hours'].join('\n\n')]);
});

test('with nothing open the copy is as it was, and what has no words to copy is still named', async () => {
  const { el, copied, form, copy } = open();
  form('');
  equal(await copy(), 'Copied.');
  el[HOLDS_WHAT] = () => ({ words: true, picture: true });
  equal(await copy(), 'Copied. Not in the copy: words in a form or field you haven’t applied, '
    + 'and the picture that is still on its way.');
  deepEqual(copied, ['Mine.', 'Mine.']);
  deepEqual(heldWords(el).filter(({ words }) => words), []);
});

test('a refused address is copied as the author wrote it, and a picture’s data is not', () => {
  const where = 'Button “Go”, Link URL';
  equal(heldText([{ where, words: 'javascript:void 0' }]), `Not on the page yet:\n\n${where}:\njavascript:void 0`);
  equal(heldText([{ where, words: 'data:image/png;base64,AAAA' }, { where, words: '  ' }]), '');
});
