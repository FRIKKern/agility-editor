import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { patchSet } from '../core/block-content.js';
import { blockWords } from '../model/block-words.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @typedef {import('../model/types.js').Block} Block */

function mount() {
  const { window } = new JSDOM('');
  const calls = [];
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBlockInspector(window.document, { onPatch: (patch) => calls.push(patch), onShowBinding() {} });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const { panel } = inspector;
  // By name: a quote's Text shares its label with a paragraph's, in a group that stays hidden meanwhile.
  const control = (name) => /** @type {HTMLInputElement} */ (panel.querySelector(`[name=${name}]`));
  const apply = panel.querySelector('ui-button[aria-label=Apply] [data-slot=button]');
  return {
    ...inspector, calls, control,
    /** The visible boxes as [label, words, read-only]. */
    boxes: () => [.../** @type {NodeListOf<HTMLInputElement>} */ (panel.querySelectorAll(
      'div[data-block-type]:not([hidden]) :is(input, textarea)'))]
      .map((box) => [box.getAttribute('aria-label'), box.value, box.readOnly]),
    empty: () => !(/** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-block-empty]'))).hidden,
    note: (name) => control(name).closest('ui-field').querySelector('ui-field-description'),
    error: (name) => /** @type {HTMLElement} */ (control(name).closest('ui-field').querySelector('ui-field-error')),
    disabled: () => apply.hasAttribute('data-disabled'),
    edit(name, value) {
      control(name).value = value;
      control(name).dispatchEvent(new window.Event('input'));
    },
    apply: () => apply.dispatchEvent(new window.Event('click')),
  };
}

const callout = { id: 'c1', type: 'callout', title: 'Take note', text: 'Add a key detail.' };
const quote = { id: 'q1', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
const NOTE = 'Filled from note. Stop filling this block to edit these words here.';

/** The block after the inspector's one patch, through the op the editor applies. @param {Block} block */
function patched(block, set) {
  return applyBlockPatch({ id: 's1', blocks: [block], layout: [] }, { op: 'patch-block', id: block.id, set })
    .section.blocks[0];
}

test('a selected callout shows its title and body, a quote its text and attribution, to edit', () => {
  const i = mount();
  i.sync({ block: callout });
  assert.equal(i.empty(), false);
  assert.deepEqual(i.boxes(), [['Title', 'Take note', false], ['Body', 'Add a key detail.', false]]);
  i.edit('title', ' Heads\u202eup ');
  i.edit('body', 'The trail\ncloses\u001bat dusk.');
  i.apply();
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'c1',
    set: { title: 'Headsup', text: 'The trail\ncloses at dusk.' } }]);
  assert.deepEqual(blockWords(patched(callout, i.calls[0].set)),
    { title: 'Headsup', text: 'The trail\ncloses at dusk.', attribution: '' });

  i.sync({ block: quote });
  assert.deepEqual(i.boxes(), [['Text', quote.text, false], ['Attribution', 'A designer', false]]);
  i.edit('quote', ' Good tools stay\n out of the way. ');
  assert.equal(i.disabled(), false);
  i.edit('attribution', 'A trail\u0000builder');
  i.apply();
  assert.deepEqual(i.calls[1], { op: 'patch-block', id: 'q1',
    set: { text: 'Good tools stay\n out of the way.', attribution: 'A trail builder' } });
});

test('a body edit updates the first string in text or content before falling back to the body slot', () => {
  /** @type {[Block, string, object][]} */
  const cases = [
    [{ id: 'c1', type: 'callout', text: ' ', content: 'From content' }, 'body', { text: 'New' }],
    [{ id: 'c1', type: 'callout', text: '', slots: { body: 'From the slot', tone: 'info' } }, 'body',
      { text: 'New' }],
    [{ id: 'c1', type: 'callout', content: ' ', slots: { body: 'From slot' } }, 'body', { content: 'New' }],
    [{ id: 'c1', type: 'callout', slots: { body: 'From the slot', tone: 'info' } }, 'body',
      { slots: { body: 'New', tone: 'info' } }],
    [{ id: 'c1', type: 'callout', title: 'Only a title' }, 'body', { text: 'New' }],
    [{ id: 'q1', type: 'quote', content: 'From content', attribution: 'Me' }, 'quote', { content: 'New' }],
    [{ id: 'q1', type: 'quote', text: '', content: 'From content' }, 'quote', { text: 'New' }],
  ];
  for (const [block, name, set] of cases) {
    const i = mount();
    i.sync({ block });
    assert.equal(i.control(name).value, blockWords(block)?.text);
    i.edit(name, 'New');
    i.apply();
    assert.deepEqual(i.calls, [{ op: 'patch-block', id: block.id, set }]);
    const updated = patched(block, i.calls[0].set);
    assert.equal(blockWords(updated)?.text, 'New', 'Web, live and Terminal read the new words');
    // A quote's words are slanted in Email, as on Web.
    assert.match(renderMailHtml([{ id: block.id, type: block.type, content: updated }]),
      /<p(?: style=\x22font-style: italic;\x22)? dir="auto">New<\/p>/);
  }
});

test('a body or a quote\'s text is required; a title or attribution may be cleared', () => {
  const i = mount();
  i.sync({ block: callout });
  i.edit('body', '  ');
  assert.equal(i.disabled(), true);
  assert.deepEqual([i.error('body').hidden, i.error('body').textContent], [false, 'Body cannot be empty.']);
  i.edit('body', callout.text);
  i.edit('title', '');
  assert.equal(i.disabled(), false);
  i.apply();
  i.sync({ block: quote });
  i.edit('quote', '');
  assert.deepEqual([i.disabled(), i.error('quote').textContent], [true, 'Text cannot be empty.']);
  i.edit('quote', quote.text);
  i.edit('attribution', '');
  i.apply();
  assert.deepEqual(i.calls.map(({ set }) => set), [{ title: '' }, { attribution: '' }]);
});

test('a bound callout\'s body and a bound quote\'s text are read-only and never applied; the other part edits', () => {
  const i = mount();
  /** @type {[Block, string, 'title' | 'attribution'][]} */
  const cases = [[callout, 'body', 'title'], [quote, 'quote', 'attribution']];
  for (const [block, locked, free] of cases) {
    const bound = { ...block, binding: { field: 'note' } };
    i.sync({ block: bound });
    assert.deepEqual([i.control(locked).value, i.control(locked).readOnly], ['[note: no value yet]', true]);
    assert.equal(i.note(locked).textContent, NOTE);
    assert.equal(i.control(free).readOnly, false);
    assert.equal(i.control(free).value, blockWords(block)?.[free]);
    i.edit(locked, 'Typed past the lock');
    assert.equal(i.disabled(), true, 'nothing to apply');
    i.edit(free, 'Edited');
    i.apply();
    const op = i.calls.at(-1);
    assert.deepEqual(op, { op: 'patch-block', id: block.id, set: { [free]: 'Edited' } });
    assert.deepEqual(patched(bound, op.set), { ...bound, [free]: 'Edited' });
  }
  // A body stored in content or the body slot locks just the same: the binding's words show as the body.
  i.sync({ block: { id: 'c2', type: 'callout', slots: { body: 'Slot words' }, binding: { field: 'note' } } });
  assert.deepEqual([i.control('body').value, i.control('body').readOnly], ['[note: no value yet]', true]);
});

test('a rich callout body or quote text is view-only and survives Apply', () => {
  const i = mount();
  const content = [{ text: 'Marked', marks: ['strong'] }];
  for (const [type, body, other] of [['callout', 'body', 'title'], ['quote', 'quote', 'attribution']]) {
    const block = { id: type, type, content };
    i.sync({ block });
    assert.deepEqual([i.control(body).value, i.control(body).readOnly], ['Marked', true]);
    assert.equal(i.note(body).textContent, 'Rich text is view-only here.');
    i.edit(body, 'Edited body');
    assert.equal(i.disabled(), true);
    i.edit(other, 'Edited');
    i.apply();
    const patch = i.calls.at(-1);
    assert.deepEqual(patch, { op: 'patch-block', id: block.id, set: { [other]: 'Edited' } });
    assert.deepEqual(patched(block, patch.set), { ...block, [other]: 'Edited' });
  }
});

test('a read-only editor locks every callout and quote box', () => {
  const i = mount();
  i.sync({ block: callout, readOnly: true });
  assert.deepEqual(i.boxes().map(([, , readOnly]) => readOnly), [true, true]);
  i.sync({ block: quote, readOnly: true });
  assert.deepEqual(i.boxes().map(([, , readOnly]) => readOnly), [true, true]);
});

test('a paragraph with displayed plain text and saved rich content can be edited', () => {
  const i = mount();
  const content = [{ text: 'Marked', marks: ['strong'] }];
  const paragraph = { id: 'p1', type: 'paragraph', text: 'Plain', content };
  i.sync({ block: paragraph });
  assert.deepEqual(i.boxes(), [['Text', 'Plain', false]]);
  i.edit('text', 'Edited');
  i.apply();
  assert.deepEqual(patched(paragraph, i.calls[0].set), { ...paragraph, text: 'Edited',
    content: [{ type: 'text', value: 'Edited' }] }, 'a reader that takes the list first has the new words too');
  i.sync({ block: { ...paragraph, text: undefined } });
  assert.deepEqual(i.boxes(), [['Text', 'Marked', true]]);
});

test('a callout\'s rich text is what every surface shows, so the body is view-only and writes back to text', () => {
  const block = /** @type {Block} */ ({ id: 'c1', type: 'callout', text: [{ type: 'text', text: 'Rich words' }],
    content: ' ', slots: { body: 'From the slot' } });
  const i = mount();
  i.sync({ block });
  assert.equal(i.control('body').value, 'Rich words');
  assert.equal(i.control('body').readOnly, true);
  assert.match(renderMailHtml([{ id: 'c1', type: 'callout', content: block }]), /<p dir="auto">Rich words<\/p>/);
  assert.deepEqual(patchSet(block, 'body', 'New'), { text: 'New' }, 'never behind the array Email reads');
});

test('a selected metric names its parts Figure and Label, and edits them as a callout title and text', () => {
  const i = mount();
  const metric = { id: 'm1', type: 'callout', tone: 'metric', title: '00%', text: 'Say what this figure counts' };
  i.sync({ block: metric });
  assert.deepEqual(i.boxes(), [['Figure', '00%', false], ['Label', 'Say what this figure counts', false]]);
  assert.equal(i.control('metricFigure').required, true);
  assert.equal(i.control('metricLabel').required, true);
  i.edit('metricFigure', '');
  assert.equal(i.error('metricFigure').hidden, false);
  assert.equal(i.error('metricFigure').textContent, 'Figure cannot be empty.');
  assert.equal(i.disabled(), true);
  i.edit('metricFigure', '48%');
  i.edit('metricLabel', '');
  assert.equal(i.error('metricLabel').textContent, 'Label cannot be empty.');
  assert.equal(i.disabled(), true);
  i.edit('metricLabel', 'of readers finish the page');
  i.apply();
  assert.deepEqual(i.calls.at(-1).set, { title: '48%', text: 'of readers finish the page' });
  assert.deepEqual(blockWords(patched(metric, i.calls.at(-1).set)),
    { title: '48%', text: 'of readers finish the page', attribution: '' });
  i.sync({ block: { ...metric, tone: undefined } });
  assert.deepEqual(i.boxes(), [['Title', '00%', false], ['Body', 'Say what this figure counts', false]]);
  assert.equal(i.control('title').required, false, 'a plain callout title stays optional');
  i.sync({ block: metric });
  assert.deepEqual(i.boxes(), [['Figure', '00%', false], ['Label', 'Say what this figure counts', false]]);
});
