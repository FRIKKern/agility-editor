import { deepEqual, equal, doesNotMatch, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { applyBlockPatch } from '../src/ops/patch-block.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

const { document: doc } = view;

/** @param {any} block @param {any} values */
async function open(block, values, field = 'url', locked = false) {
  const editor = /** @type {any} */ (doc.createElement('bp-agility')), inspector = doc.createElement('aside');
  doc.body.replaceChildren(editor, inspector);
  editor.section = pageWith({ id: 'b', href: '/own', ...block });
  editor.fields = [{ title: 'cta', name: field === 'gone' ? 'other' : 'cta', type: field === 'gone' ? 'url' : field }];
  editor.values = values;
  editor.toggleAttribute('readonly', locked);
  mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector, getDraft: () => undefined }));
  editor.select(['b']);
  await quiet();
  const panel = /** @type {any} */ (inspector);
  const words = panel.querySelector('[aria-label="Link text"]'), url = panel.querySelector('[aria-label="Link URL"]');
  const stored = () => editor.section.blocks[1];
  function page() {
    const result = renderPageShape({ id: 'story', draft: false, updatedAt: null, rev: 'a', sections: [editor.section],
      readingOrder: ['top', 'b', 'last'], fields: editor.fields, values: editor.values });
    equal(result.status, 200, JSON.stringify(result.findings));
    const template = doc.createElement('template');
    template.innerHTML = result.html;
    equal(template.content.querySelector('[data-block=last]')?.textContent, 'Last');
    const link = template.content.querySelector('[data-block=b]');
    return link && [link.textContent, link.getAttribute('href')];
  }
  const refused = (/** @type {object} */ set) => throws(() => applyBlockPatch(editor.section,
    { op: 'patch-block', id: 'b', set }), { code: 'binding' });
  return { editor, words, url, stored, page, refused, panel };
}

for (const type of ['action', 'button', 'link']) {
  for (const [key, value, fallback] of [
    ['label', '/live', ''], ['text', '/live', ''], ['text', '/live', '/other'],
    ['title', null, '/backup'], ['content', '/live', '']]) {
    test(`${type} with ${key} and fallback "${fallback}" lets the author edit and undo Link text`, async () => {
      const binding = { field: 'cta', ...(key !== 'text' && { mode: 'link' }), ...(fallback && { fallback }) };
      const { editor, words, url, stored, page, refused, panel } = await open(
        { type, [key]: 'Go', binding }, { cta: value });
      const before = structuredClone(stored()), address = value ?? fallback;
      const original = key === 'content' ? null : ['Go', address];
      deepEqual(page(), original);
      equal(words.closest('[data-block-type]').hidden, false);
      equal(words.value, original ? 'Go' : '');
      equal(url.value, address);
      equal(url.readOnly, true);
      refused({ href: '/wrong' });
      refused({ href: '/wrong', label: 'Other' });
      equal(words.readOnly, false, 'the address field does not supply Link text');
      doesNotMatch(words.closest('ui-field').textContent, /Filled from/);
      words.value = 'Visit';
      words.dispatchEvent(new view.Event('input', { bubbles: true }));
      panel.querySelector('[aria-label=Apply] [data-slot=button]').click();
      await quiet();
      const after = { ...before, [key === 'text' ? 'text' : 'label']: 'Visit' };
      deepEqual(stored(), after);
      deepEqual(page(), ['Visit', address]);
      const canvas = editor.querySelector('[data-block-id=b] a');
      equal(canvas?.textContent, 'Visit');
      equal(canvas?.getAttribute('href'), address);
      editor.undo();
      await quiet();
      deepEqual(stored(), before);
      deepEqual(page(), original);
      editor.redo();
      await quiet();
      deepEqual(stored(), after);
      deepEqual(page(), ['Visit', address]);
    });
  }
}

for (const type of ['action', 'button', 'link']) for (const fallback of ['', 'Backup']) {
  test(`${type}: a text binding locks words in both keys, fallback "${fallback}"`, async () => {
    const binding = { field: 'cta', mode: 'text', ...(fallback && { fallback }) };
    const { words, url, page, refused } = await open({ type, label: 'Go', binding },
      fallback ? {} : { cta: 'Visit' }, 'text');
    deepEqual(page(), [fallback || 'Visit', '/own']);
    equal(words.closest('[data-block-type]').hidden, false);
    equal(words.readOnly, true);
    equal(words.value, fallback || 'Visit');
    equal(url.readOnly, false);
    refused({ text: 'Other' });
    refused({ label: 'Other' });
  });
}

for (const field of ['url', 'gone']) {
  test(`no address (${field}): the placeholder stays locked`, async () => {
    const { words, url, page } = await open({ type: 'action', label: 'Go', binding: { field: 'cta' } }, {}, field);
    equal(page(), null);
    match(words.value, field === 'gone' ? /no longer/ : /no value yet/);
    equal(words.readOnly, true);
    equal(url.readOnly, true);
  });
}

test('an empty string hides the action even with a fallback', async () => {
  const { words, url, page } = await open({ type: 'action', text: 'Go',
    binding: { field: 'cta', mode: 'link', fallback: '/backup' } }, { cta: '' });
  equal(page(), null);
  equal(words.value, 'Go');
  equal(words.readOnly, false);
  equal(url.value, '');
  equal(url.readOnly, true);
});

test('the app can still lock the whole page', async () => {
  const { words, url, page } = await open({ type: 'action', label: 'Go', binding: { field: 'cta' } },
    { cta: '/live' }, 'url', true);
  deepEqual(page(), ['Go', '/live']);
  equal(words.value, 'Go');
  equal(words.readOnly, true);
  equal(url.readOnly, true);
});

test('an unfinished label stays in the panel across selection changes', async () => {
  const { editor, words, stored } = await open({ type: 'action', label: 'Go', binding: { field: 'cta' } },
    { cta: '/live' });
  equal(words.readOnly, false);
  words.value = '';
  words.dispatchEvent(new view.Event('input', { bubbles: true }));
  editor.select(['last']);
  await quiet();
  editor.select(['b']);
  await quiet();
  equal(words.value, '');
  equal(words.hasAttribute('data-invalid'), true);
  equal(stored().label, 'Go');
});
