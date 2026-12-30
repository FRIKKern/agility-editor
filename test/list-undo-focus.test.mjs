import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { mountBarKeys } from '../src/chrome/bar-keys.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';

const { window } = new JSDOM('<!doctype html><body>');
for (const key of ['window', 'document', 'customElements', 'MutationObserver', 'HTMLElement', 'Node', 'Element',
  'CustomEvent', 'Event', 'DOMParser', 'HTMLFieldSetElement', 'HTMLFormElement', 'HTMLInputElement',
  'HTMLButtonElement', 'getComputedStyle', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLLabelElement',
  'ShadowRoot', 'AbortController']) globalThis[key] = window[key];
globalThis.CSS = { escape: id => id };
// jsdom lacks the form submission and validity methods used by the SDK's form-associated checkbox.
window.ElementInternals.prototype.setFormValue ??= () => {};
window.ElementInternals.prototype.setValidity ??= () => {};
await import('@agility/editor/parts');
await import('../src/element/bp-agility.js');

const old = ['A', 'B', 'C'], now = ['Alpha', 'Beta', 'Gamma'];
async function page(before = old, after = now, task = false) {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const editor = root.appendChild(document.createElement('bp-agility'));
  const inspector = root.appendChild(document.createElement('aside'));
  const list = { id: 'l', type: 'list', items: before, task };
  editor.section = { type: 'section', id: 's', blocks: [list, { ...list, id: 'b' }],
    layout: { mode: 'place', article: true, compactOrder: 'article', relations: [],
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true, places: { l: { area: [1, 5, 2, 21] } } } } } };
  const sync = mountBlockInspector({ doc: document, editor, inspector, getDraft: () => undefined });
  mountBarKeys(root, editor);
  editor.select(['l']);
  const ops = [];
  editor.addEventListener('bp-agility:ops', e => ops.push(e.detail.history));
  assert.ok(editor.apply({ op: 'patch-block', id: 'l', set: { items: after } }, 'Change list'));
  await Promise.resolve();
  const find = label => inspector.querySelector(
    `:is(input,ui-checkbox)[aria-label="${label}"],ui-button[aria-label="${label}"] [data-slot=button]`);
  function focus(label) {
    const at = find(label);
    at.focus();
    assert.ok(document.activeElement === at, label);
    return at;
  }
  function receive(items = ['Their words']) {
    const patch = { op: 'patch-block', id: 'l', set: { items } };
    assert.ok(editor[STANDALONE_HISTORY]().receive({ prevRev: editor.rev, rev: '2', actor: 'agent', patch }));
    sync();
  }
  return { editor, find, ops, focus, receive };
}

function key(side) {
  const event = new window.KeyboardEvent('keydown', {
    key: 'z', ctrlKey: true, shiftKey: side === 'redo', bubbles: true, cancelable: true,
  });
  assert.equal(document.activeElement.dispatchEvent(event), false);
}

const cases = [
  ...[1, 2, 3].flatMap(n => [`Remove item ${n}`, `Item ${n}`, `Item ${n} completed`].map(label => [label])),
  ['Move up item 2'], ['Move up item 3'], ['Move down item 1'], ['Move down item 2'],
  ['Move down item 2', 'Move up item 2', ['One', 'Two']],
  ['Move down item 1', 'Item 1', ['One']],
  ['Remove item 3', 'Item 2', ['One', 'Two']],
  ['Remove item 1', 'Add item', []],
];

for (const side of ['undo', 'redo']) {
  for (const [label, expected = label, end = old] of cases) {
    test(`${side} from ${label} to ${expected}`, async () => {
      const undo = side === 'undo', task = label.endsWith('completed');
      const { editor, focus, find, ops } = await page(undo ? end : now, undo ? now : end, task);
      if (!undo) { editor.undo(); await Promise.resolve(); }
      const before = focus(label);
      if (task) assert.equal(before.getAttribute('role'), 'checkbox');
      const field = before.localName === 'input';
      if (field) {
        // Native text inputs own Ctrl+Z. Take the page's step through its API with the caret still inside.
        before.setSelectionRange(3, 3);
        editor[side]();
      } else key(side);
      await Promise.resolve();
      assert.deepEqual(ops, undo ? [undefined, 'undo'] : [undefined, 'undo', 'redo']);
      assert.deepEqual(editor.section.blocks[0].items, end);
      assert.ok(!before.isConnected);
      assert.ok(document.activeElement === find(expected), `focused ${document.activeElement.localName}`);
      if (field) assert.deepEqual([document.activeElement.selectionStart, document.activeElement.selectionEnd], [1, 1]);
    });
  }
}

test('a caret in longer words stays at its offset', async () => {
  const { editor, focus, find } = await page(now, ['Oil', 'Wick', 'Glass']);
  focus('Item 2').setSelectionRange(2, 2);
  editor.undo();
  await Promise.resolve();
  assert.equal(find('Item 2').value, 'Beta');
  assert.ok(document.activeElement === find('Item 2'));
  assert.equal(document.activeElement.selectionStart, 2);
});

test('no focus in the panel before Undo', async () => {
  const { editor, find } = await page();
  assert.ok(document.activeElement === document.body);
  editor.undo();
  await Promise.resolve();
  assert.equal(find('Item 1').value, 'A');
  assert.ok(document.activeElement === document.body);
});

test('Undo from outside the rows leaves Add item alone', async () => {
  const { focus, find } = await page();
  const add = focus('Add item');
  key('undo');
  await Promise.resolve();
  assert.equal(find('Item 1').value, 'A');
  assert.ok(document.activeElement === add);
});

test('another list chosen before focus returns', async () => {
  const { focus, editor, find } = await page();
  focus('Remove item 2');
  key('undo');
  editor.select(['b']);
  await Promise.resolve();
  assert.deepEqual(editor.selected, ['b']);
  assert.equal(find('Item 1').value, 'A');
  assert.ok(document.activeElement === document.body);
});

test('an author has already moved on', async () => {
  const { focus, find } = await page();
  focus('Move down item 1');
  key('undo');
  const next = focus('Item 3');
  await Promise.resolve();
  assert.equal(find('Item 1').value, 'A');
  assert.ok(document.activeElement === next);
});

test('the editor locks before focus returns', async () => {
  const { editor, focus, find } = await page();
  focus('Remove item 1');
  key('undo');
  editor.readOnly = true;
  await Promise.resolve();
  assert.ok(find('Item 1').readOnly);
  assert.ok(document.activeElement === document.body);
});

test('a locked editor takes no step', async () => {
  const { editor, focus, ops } = await page();
  const field = focus('Item 1');
  editor.readOnly = true;
  await Promise.resolve();
  editor.undo();
  await Promise.resolve();
  assert.ok(field.readOnly && document.activeElement === field);
  assert.deepEqual(ops, [undefined]);
  assert.deepEqual(editor.section.blocks[0].items, now);
});

test('another author changes the list while focus is elsewhere', async () => {
  const { focus, receive, find, ops } = await page();
  const add = focus('Add item');
  receive();
  await Promise.resolve();
  assert.equal(find('Item 1').value, 'Their words');
  assert.ok(document.activeElement === add);
  assert.deepEqual(ops, [undefined]);
});

test('unapplied words stay in the same field when another author changes the items', async () => {
  const { editor, focus, receive, ops } = await page();
  const at = focus('Item 1');
  at.value = 'My words';
  at.dispatchEvent(new Event('input', { bubbles: true }));
  receive();
  await Promise.resolve();
  assert.ok(document.activeElement === at);
  assert.equal(at.value, 'My words');
  assert.deepEqual(editor.section.blocks[0].items, ['Their words']);
  assert.deepEqual(ops, [undefined]);
});

const twin = { text: 'Beta', checked: true };
const changes = [
  ['insert above', ['New', ...now], 3],
  ['remove above', ['Beta', 'Gamma'], 1],
  ['move past', ['Gamma', 'Alpha', 'Beta'], 3],
  ['remove Beta', ['Alpha', 'Gamma'], 0],
  ['empty the list', [], 0],
  ['change two rows', ['Alpha', 'Delta', 'Epsilon'], 0],
  ['duplicate Beta', ['Alpha', 'Beta', 'Beta', 'Gamma'], 0],
  ['one twin left', now, 0, ['Alpha', 'Beta', 'Beta', 'Gamma']],
  ['same words, different ticks', ['Alpha', 'Beta', twin], 3, ['Alpha', twin, 'Beta']],
];

for (const remove of [true, false]) {
  const label = n => remove ? `Remove item ${n}` : `Item ${n}`;
  async function nextKey(t, change, items, wanted, initial = now) {
    const { editor, find, focus, receive } = await page(old, initial);
    const before = focus(label(2));
    if (!remove) before.setSelectionRange(2, 2);
    receive(items);
    await Promise.resolve();
    assert.deepEqual(editor.section.blocks[0].items, items);
    assert.ok(!before.isConnected);
    const at = document.activeElement, n = items.findIndex((_, i) => find(label(i + 1)) === at) + 1;
    const caret = remove ? [] : [at.selectionStart, at.selectionEnd];
    const words = () => [...document.querySelectorAll('[name=list-item]')].map(input => input.value);
    const expected = items.map(item => item.text ?? item), key = remove ? 'Enter' : 'x';
    assert.deepEqual(words(), expected);
    if (wanted && remove) expected.splice(wanted - 1, 1);
    if (wanted && !remove) {
      const text = expected[wanted - 1];
      expected[wanted - 1] = text.slice(0, 2) + 'x' + text.slice(2);
    }
    const press = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    // The SDK handles Enter. Supply the default text insertion missing in jsdom.
    if (at.dispatchEvent(press) && !remove && at.matches('input')) {
      at.setRangeText(key, at.selectionStart, at.selectionEnd, 'end');
      at.dispatchEvent(new Event('input', { bubbles: true }));
    }
    t.diagnostic(`${change}: ${key} on ${n || at.localName} gives ${JSON.stringify(words())}`);
    assert.deepEqual(words(), expected);
    assert.equal(n, wanted);
    if (!n) assert.ok(at === document.body);
    else if (!remove) assert.deepEqual(caret, [2, 2]);
  }
  for (const change of changes) {
    test(`receive: ${change[0]} with focus on ${label(2)}`, t => nextKey(t, ...change));
  }
  test(`receive: only words changed or the whole item replaced under ${label(2)}`, async t => {
    const before = ['Alpha', twin, 'Gamma'];
    await nextKey(t, 'rename Beta', ['Alpha', { text: 'Delta', checked: true }, 'Gamma'], 2, before);
    await nextKey(t, 'replace Beta', ['Alpha', { text: 'Delta', checked: false }, 'Gamma'], 0, before);
  });
}

for (const name of ['Move up item', 'Move down item', 'Item']) {
  test(`receive: follow ${name} when a task moves`, async () => {
    const { find, focus, receive } = await page(old, now, true);
    const label = n => `${name} ${n}${name === 'Item' ? ' completed' : ''}`;
    focus(label(2));
    receive(['New', ...now]);
    await Promise.resolve();
    assert.ok(document.activeElement === find(label(3)));
  });
}

test('the app replaces the section and selects the same list', async () => {
  const { editor, focus, find } = await page();
  focus('Remove item 2');
  const section = editor.section;
  section.blocks[0].items.unshift('New');
  editor.section = section;
  editor.select(['l']);
  await Promise.resolve();
  assert.equal(find('Item 3').value, 'Beta');
  assert.ok(document.activeElement === find('Remove item 3'));
  editor.section = { ...section, id: 'other' };
  editor.select(['l']);
  await Promise.resolve();
  assert.ok(document.activeElement === document.body);
});

test('receive: a number can be reworded, a changed tick is more than words', async () => {
  for (const [a, b, keep] of [[123, 234, true], [{ content: 123 }, { content: 234 }, true],
    [{ text: 'Beta', checked: null }, { text: 'Delta', checked: false }, false]]) {
    const { focus, find, receive } = await page(['A', a, 'C'], ['A', a, 'D']);
    focus('Item 2').setSelectionRange(2, 2);
    receive(['A', b, 'D']);
    await Promise.resolve();
    assert.equal(find('Item 2').value, String(b.content ?? b.text ?? b));
    assert.ok(document.activeElement === (keep ? find('Item 2') : document.body));
  }
});
