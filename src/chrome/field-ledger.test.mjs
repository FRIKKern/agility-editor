import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { createFieldLedger } from './field-ledger.js';
import { bootStandalone } from './standalone-shell.js';

const TITLE = { name: 'title', title: 'Title', type: /** @type {const} */ ('string') };
const LEAD = { name: 'lead', title: 'Lead', type: /** @type {const} */ ('text') };
const page = (/** @type {Record<string, string>} */ bindings) => ({
  blocks: ['h1', 'p1'].map((id) => ({ id, ...(bindings[id] && { binding: { field: bindings[id] } }) })),
});

test('a field an edit added leaves on the Undo that unbinds it and comes back on Redo', () => {
  const ledger = createFieldLedger();
  ledger.note([TITLE], [TITLE, LEAD]);
  const list = [TITLE, LEAD];
  assert.strictEqual(ledger.settle(list, page({ h1: 'lead' }), undefined), list, 'the edit itself changes nothing');
  const undone = ledger.settle(list, page({}), 'undo');
  assert.deepEqual(undone, [TITLE]);
  assert.deepEqual(ledger.settle(undone, page({ h1: 'lead' }), 'redo'), [TITLE, LEAD]);
});

test('a field stays while another block uses it, when unbound by hand, and when the draft brought it', () => {
  const ledger = createFieldLedger();
  ledger.note([TITLE], [TITLE, LEAD]);
  const list = [TITLE, LEAD];
  assert.strictEqual(ledger.settle(list, page({ p1: 'lead' }), 'undo'), list, 'another block still uses it');
  assert.strictEqual(ledger.settle(list, page({}), undefined), list, 'Unbind by hand keeps the field to bind again');
  assert.strictEqual(ledger.settle(list, page({}), 'redo'), list);
  assert.deepEqual(ledger.settle(list, page({}), 'undo'), [TITLE], 'the draft\'s own field stays');
  ledger.clear();
  assert.strictEqual(ledger.settle(list, page({}), 'undo'), list, 'a loaded draft\'s fields are all its own');
  assert.strictEqual(ledger.settle(undefined, page({}), 'undo'), undefined, 'no list stays no list');
});

test('the shell saves the field list Undo and Redo leave: Create and bind, Undo, Redo', async (t) => {
  const { editor, initial, fetch } = fixture(t);
  fetch.mock.mockImplementation(async (path, options) => {
    if (path === '/api/draft' && !options?.method) return Response.json({ ...initial, fields: [TITLE] });
    const { section, fields } = JSON.parse(options.body);
    return Response.json({ section, fields, rev: '2' });
  });
  /** @type {(list: any[]) => void} */ let setFields = () => {};
  await bootStandalone(editor, [{ id: 'binding', mount: (ctx) => { ({ setFields } = ctx); } }]);
  const sent = () => JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).fields.map(({ name }) => name);
  const step = async (/** @type {string | undefined} */ field, /** @type {string} */ history = '') => {
    const section = structuredClone(initial.section);
    if (field) section.blocks[0].binding = { field };
    editor.section = section;
    editor.dispatchEvent(new CustomEvent('bp-agility:ops', { detail: { ops: [], rev: '1', history } }));
    await setImmediate();
  };

  setFields([TITLE, LEAD]);
  await step('lead');
  assert.deepEqual(sent(), ['title', 'lead']);
  await step(undefined, 'undo');
  assert.deepEqual(sent(), ['title'], 'Undo takes the new field out of the saved list');
  assert.deepEqual(editor.fields?.map(({ name }) => name), ['title']);
  await step('lead', 'redo');
  assert.deepEqual(sent(), ['title', 'lead'], 'Redo brings it back');
  await step(undefined);
  assert.deepEqual(sent(), ['title', 'lead'], 'Unbind by hand keeps it');
});

test('Undo of Stop filling a block whose field is missing saves it as missing, so no field is added', async (t) => {
  const { editor, initial, fetch } = fixture(t);
  fetch.mock.mockImplementation(async (path, options) => {
    if (path === '/api/draft' && !options?.method) return Response.json({ ...initial, fields: [TITLE] });
    const { section, fields } = JSON.parse(options.body);
    return Response.json({ section, fields, rev: '2' });
  });
  await bootStandalone(editor, []);
  const body = () => JSON.parse(fetch.mock.calls.at(-1).arguments[1].body);
  const step = async (/** @type {string | undefined} */ field, /** @type {string} */ history = '') => {
    const section = structuredClone(initial.section);
    if (field) section.blocks[0].binding = { field };
    editor.section = section;
    editor.dispatchEvent(new CustomEvent('bp-agility:ops', { detail: { ops: [], rev: '1', history } }));
    await setImmediate();
  };
  await step(undefined);
  assert.equal(body().missing, undefined, 'Stop filling says nothing is missing');
  await step('intro', 'undo');
  assert.deepEqual([body().fields.map(({ name }) => name), body().missing], [['title'], ['intro']]);
  await step('intro');
  assert.equal(body().missing, undefined, 'the next edit leaves it to the stored draft');
});
