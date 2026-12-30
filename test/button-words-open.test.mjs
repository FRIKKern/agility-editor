import { deepEqual, equal, doesNotMatch, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { historyStore } from '../src/chrome/standalone-history-store.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { applyBlockPatch } from '../src/ops/patch-block.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';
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

function typeWords(words, value) {
  equal(words.readOnly, false);
  words.value = value;
  words.dispatchEvent(new view.Event('input', { bubbles: true }));
}

test('an unrelated Undo leaves unfinished words waiting for the address', async () => {
  const { editor, words, url } = await open({ type: 'action', label: 'Go', binding: { field: 'cta' } },
    { cta: '/live' });
  typeWords(words, 'Half written');
  equal(editor.apply({ op: 'field-value', id: 'b', name: 'cta', before: { value: '/live' }, after: { from: 0 } }), true);
  await quiet();
  equal(editor.apply({ op: 'patch-block', id: 'last', set: { text: 'End' } }), true);
  await quiet();
  equal(editor.undo(), true);
  await quiet();
  equal(words.readOnly, true);
  equal(editor.undo(), true);
  await quiet();
  equal(url.value, '/live');
  equal(words.readOnly, false);
  equal(words.value, 'Half written');
});

for (const type of ['button', 'link']) test(type + ' reports a replaced hidden label', async () => {
  const { words, panel, stored, editor } = await open({ type, text: 'Go', label: 'Donate now',
    binding: { field: 'cta', mode: 'link' } }, { cta: '/live' });
  equal(words.value, 'Go');
  typeWords(words, 'Visit');
  panel.querySelector('[aria-label=Apply] [data-slot=button]').click();
  await quiet();
  deepEqual([stored().text, stored().label], ['Visit', 'Visit']);
  match(editor.querySelector('[data-slot=agility-key-note]').textContent, /other words or formatting.*replaced/);
  equal(editor.undo(), true);
  await quiet();
  deepEqual([stored().text, stored().label], ['Go', 'Donate now']);
});

test('a saved label step under a text fallback allows Undo and Redo but no new edit', async () => {
  const { editor, stored, refused } = await open({ type: 'action', label: 'Local',
    binding: { field: 'cta', mode: 'text', fallback: 'Backup' } }, {}, 'text');
  equal(editor.apply({ op: 'patch-block', id: 'last', set: { text: 'Second' } }), true);
  await quiet();
  const stack = editor[STANDALONE_HISTORY](), steps = stack.snapshot(1);
  steps.undo.push({ ...steps.undo[0], ops: [{ op: 'patch-block', id: 'b', set: { label: 'Go' } }] });
  const store = historyStore(view), draft = { rev: '1', section: editor.section };
  store.save(draft, { ...steps, fields: editor.fields });
  stack.restoreSnapshot(store.load(draft).history);
  equal(editor.undo(), true);
  await quiet();
  equal(stored().label, 'Go');
  equal(editor.undo(), true);
  await quiet();
  equal(editor.section.blocks[2].text, 'Last');
  equal(editor.apply({ op: 'patch-block', id: 'b', set: { label: 'New' } }), false);
  refused({ label: 'New' });
  equal(editor.redo(), true);
  await quiet();
  equal(editor.redo(), true);
  await quiet();
  deepEqual([stored().label, editor.section.blocks[2].text], ['Local', 'Second']);
});

test('contract 0.2 keeps refused Link text when the author chooses another block', async () => {
  const { editor, words, panel, stored } = await open({ type: 'button', title: 'Go',
    binding: { field: 'cta', mode: 'link', fallback: '/backup' } }, { cta: null });
  let sent = 0;
  const errors = [];
  editor.addEventListener('bp-agility:error', e => errors.push(e.detail.message));
  editor.contract = '0.2';
  editor.accept = async () => { sent++; return { rev: '2', field_revs: {} }; };
  await quiet();
  typeWords(words, 'Mine');
  panel.querySelector('[aria-label=Apply] [data-slot=button]').click();
  await quiet();
  match(errors[0], /page is unchanged/);
  editor.select(['last']);
  await quiet();
  editor.select(['b']);
  await quiet();
  equal(sent, 0);
  equal(stored().label, undefined);
  equal(words.value, 'Mine');
});

for (const binding of [undefined, { field: 'cta', mode: 'link' }]) {
  test(`a contract change alone keeps half-written words, ${binding ? 'bound' : 'unbound'}`, async () => {
    const { editor, words } = await open({ type: 'action', label: 'Go', ...(binding && { binding }) },
      { cta: '/live' });
    typeWords(words, 'Half written');
    editor.contract = '0.2';
    await quiet();
    equal(words.value, 'Half written');
    editor.select(['last']);
    await quiet();
    editor.select(['b']);
    await quiet();
    equal(words.value, 'Half written');
  });
}

const other = () => pageWith({ id: 'b', type: 'action', label: 'New', href: '/new' });
const swaps = {
  'page, then contract': (editor) => { editor.section = other(); editor.contract = '0.2'; },
  'contract, then page': (editor) => { editor.contract = '0.2'; editor.section = other(); },
  'document, page and contract': (editor) => {
    editor.setAttribute('doc-id', 'other'); editor.section = other(); editor.contract = '0.2';
  },
};
for (const [name, swap] of Object.entries(swaps)) for (const left of [false, true]) {
  test(`${name}: words ${left ? 'left in a block' : 'being written'} are named, not put in the new page`, async (t) => {
    const { editor } = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }],
      { section: pageWith({ id: 'b', type: 'action', label: 'Go', href: '/own', binding: { field: 'cta' } }),
        fields: [{ title: 'cta', name: 'cta', type: 'url' }], values: { cta: '/live' } });
    const words = doc.querySelector('[data-slot=agility-block-inspector] [aria-label="Link text"]');
    const seen = () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent).join(' ');
    editor.select(['b']);
    await quiet();
    // Empty words can't be applied, so they wait when the author chooses another block.
    typeWords(words, left ? '' : 'Half written');
    if (left) {
      editor.select(['last']);
      await quiet();
    }
    const said = left ? /page was replaced.*edit.*gone/ : /page was replaced.*gone: Half written/;
    doesNotMatch(seen(), said);
    swap(editor);
    await quiet();
    match(seen(), said);
    editor.select(['b']);
    await quiet();
    equal(words.value, 'New');
    equal(editor.section.blocks[1].label, 'New');
    match(seen(), said);
  });
}
