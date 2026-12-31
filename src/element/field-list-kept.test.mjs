// The field list belongs to the document. What a field says that the editor doesn't use is saved as it was.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { readDraftBody } from '../../scripts/lib/draft.mjs';
import { initialPage, service } from '../../test-support/field-flow-service.mjs';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { createFieldLedger } from '../chrome/field-ledger.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
const { mountAgilityEditor } = await import('./sdk.js');
await import('./bp-agility.js');

const LEAD = { name: 'lead', title: 'Lead', type: /** @type {const} */ ('text'), required: true,
  description: 'At most two sentences.', options: { rows: 3 } };
const press = async (label) => {
  document.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  await setImmediate();
};
const type = (label, words) => {
  const input = /** @type {any} */ (document.querySelector(`[aria-label="${label}"]`));
  input.value = words;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

test('an app’s field list is saved as it was, also when a field is filled, added and undone', async () => {
  const page = /** @type {any} */ (initialPage());
  Object.assign(page, { fields: [structuredClone(LEAD)], values: { lead: 'First' } });
  page.sections[0].blocks[0].binding = { field: 'lead', mode: 'text' };
  const server = service(page);
  document.body.replaceChildren(document.createElement('main'));
  const app = await mountAgilityEditor(document.querySelector('main'), { barkpark: server.options });
  const { editor } = app, stored = async () => { await app.save(); return server.page; };
  editor.select(['h1']);
  await press('Edit paragraph');
  type('Edit Lead', 'Second');
  await press('Apply paragraph');
  assert.equal(editor.values.lead, 'Second');
  assert.deepEqual((await stored()).fields, [LEAD]);
  editor.select(['p1']);
  type('Field name', 'summary');
  type('Field title', 'Summary');
  await press('Add field and fill this block');
  assert.deepEqual((await stored()).fields.map(({ name }) => name), ['lead', 'summary']);
  editor.undo();
  await setImmediate();
  assert.deepEqual((await stored()).fields, [LEAD]);
});

const FORM = '[aria-label="Edit paragraph"][role=group]';
/** Picks the field `f` for the chosen block. */
async function fill() {
  const select = /** @type {any} */ (document.querySelector('ui-select[aria-label="Document field"]'));
  select.value = 'f';
  select.dispatchEvent(new Event('valuechange'));
  await Promise.resolve();
  await press('Fill this block');
}
/** Puts the chosen block's words in the field `f`. */
async function overwrite() {
  await fill();
  await press('Overwrite with this block');
}

/** A page with p1 filled from a field, or not, and the list given to the panel at once or loaded into it. */
function panelPage(field, value, { load = false, bound = true, text = 'Own words' }) {
  document.body.replaceChildren();
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.append(editor);
  const [section] = initialPage().sections;
  section.blocks[1] = /** @type {any} */ ({ id: 'p1', type: 'paragraph', text,
    ...(bound && { binding: { field: field.name, mode: 'text' } }) });
  Object.assign(editor, { section, fields: [field] });
  const panel = mountBindingPanel(editor, document.body, { values: { [field.name]: value },
    ...(!load && { fields: [field] }) });
  if (load) panel.load({ section, fields: [field] });
  editor.select(['p1']);
  return { editor, panel };
}

for (const [route, load] of /** @type {[string, boolean][]} */ ([['given to the panel', false], ['loaded', true]])) {
  test(`a list ${route}: a readOnly field can’t be changed, and the words stay in the form`, async () => {
    const field = { name: 'f', title: 'F', type: /** @type {const} */ ('text'), readOnly: true };
    const { editor, panel } = panelPage(field, 'Published price', { load });
    await press('Edit paragraph');
    type('Edit F', 'Mine');
    await press('Apply paragraph');
    assert.equal(editor.values.f, 'Published price');
    assert.equal(/** @type {any} */ (document.querySelector('[aria-label="Edit F"]')).value, 'Mine');
    assert.match(document.querySelector(FORM).textContent, /can’t be changed\. Press Cancel paragraph\./);
    assert.deepEqual(panel.fields, [field]);
  });

  test(`a list ${route}: a block’s words don’t go in a readOnly field`, async () => {
    const field = { name: 'f', title: 'F', type: /** @type {const} */ ('text'), readOnly: true };
    const { editor } = panelPage(field, 'Published price', { load, bound: false });
    await overwrite();
    assert.equal(editor.values.f, 'Published price');
    assert.deepEqual([editor.section.blocks[1].text, editor.section.blocks[1].binding], ['Own words', undefined]);
    assert.match(document.body.textContent, /cannot be edited/);
  });

  test(`a list ${route}: a required field isn’t emptied by an empty block`, async () => {
    const field = { name: 'f', title: 'F', type: /** @type {const} */ ('text'), required: true };
    const { editor } = panelPage(field, 'Published price', { load, bound: false, text: '' });
    await overwrite();
    assert.equal(editor.values.f, 'Published price');
    assert.equal(editor.section.blocks[1].binding, undefined);
    assert.match(document.body.textContent, /requires content/);
  });
}

test('a lock that comes and goes leaves an unanswered question, and the answer still counts', async () => {
  const field = { name: 'f', title: 'F', type: /** @type {const} */ ('text') };
  const { editor } = panelPage(field, 'Published price', { bound: false });
  await fill();
  const question = document.querySelector('[data-slot=agility-asks]');
  assert.match(question.textContent, /already has content/);
  for (const readOnly of [true, false]) {
    editor.readOnly = readOnly;
    await setImmediate();
    assert.equal(document.querySelector('[data-slot=agility-asks]'), question);
    assert.equal(editor.values.f, 'Published price');
  }
  await press('Overwrite with this block');
  assert.equal(editor.values.f, 'Own words');
});

test('in an app, a refused edit of a readOnly field says how to go on, and then the page can be saved', async () => {
  const page = /** @type {any} */ (initialPage()), field = { ...LEAD, readOnly: true };
  Object.assign(page, { fields: [field], values: { lead: 'Published price' } });
  page.sections[0].blocks[0].binding = { field: 'lead', mode: 'text' };
  const server = service(page);
  document.body.replaceChildren(document.createElement('main'));
  const app = await mountAgilityEditor(document.querySelector('main'), { barkpark: server.options });
  const { editor } = app;
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Another change' } }));
  editor.select(['h1']);
  await press('Edit paragraph');
  type('Edit Lead', 'Mine');
  // As with any open form, also one that could be applied.
  await assert.rejects(app.save(), /Apply or cancel the paragraph edit first\./);
  await press('Apply paragraph');
  editor.select(['p1']);
  await setImmediate();
  const bar = document.querySelector('[data-slot=agility-bar]').textContent;
  assert.match(bar, /Published price.* isn’t applied: This field can’t be changed\. Press Cancel paragraph\./);
  assert.doesNotMatch(bar, /no value yet/);
  assert.ok(document.querySelector(FORM), 'the words are still there');
  await press('Cancel paragraph');
  assert.equal(document.querySelector(FORM), null);
  await app.save();
  assert.equal(server.page.sections[0].blocks[1].text, 'Another change');
  assert.deepEqual([server.page.values, server.page.fields], [{ lead: 'Published price' }, [field]]);
});

test('Add field back brings all of the field back', () => {
  document.body.replaceChildren();
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.append(editor);
  const [section] = initialPage().sections;
  /** @type {any} */ (section.blocks[0]).binding = { field: 'lead' };
  editor.section = section;
  const panel = mountBindingPanel(editor, document.body, { fields: [LEAD] });
  editor.select(['h1']);
  panel.load({ section, fields: [] });
  document.querySelector('ui-button[aria-label="Add field “lead” back"] [data-slot=button]').click();
  assert.deepEqual(panel.fields, [LEAD]);
});

test('Agility’s own draft, and the fields kept with the Undo steps, keep all of a field', () => {
  assert.deepEqual(readDraftBody({ section: initialPage().sections[0], fields: [LEAD] }, []).fields, [LEAD]);
  const ledger = createFieldLedger();
  ledger.note([], [LEAD]);
  assert.deepEqual(ledger.fields(), [LEAD]);
});

test('a list that is loaded can be copied: functions in a field are left out, and all else is kept', () => {
  const plain = { ...LEAD, options: { layout: 'radio', list: ['One', null, { value: 2 }] }, empty: null };
  const field = { ...plain, validation: () => true, [Symbol('mark')]: 1,
    options: { ...plain.options, list: ['One', () => 'Two', { value: 2, when: () => true }], filter: () => true } };
  const { panel } = panelPage(/** @type {any} */ (plain), 'Words', { load: false });
  panel.load(/** @type {any} */ ({ section: null, fields: [field] }));
  assert.deepEqual(structuredClone(panel.fields), [plain]);
});

test('an app’s list whose fields point back to their group opens, and is saved', async () => {
  const group = /** @type {any} */ ({ title: 'For search' }), a = { ...LEAD, group }, b = { ...LEAD, name: 'b', group };
  group.fields = [a, b];
  document.body.replaceChildren(document.createElement('main'));
  const app = await mountAgilityEditor(document.querySelector('main'),
    { section: initialPage().sections[0], fields: [a, b], values: {} });
  assert.deepEqual(app.editor.fields, [LEAD, { ...LEAD, name: 'b' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(app.editor.fields)), app.editor.fields);
});
