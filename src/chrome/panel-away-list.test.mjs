// Every control and line in the panel, Proof, Fill from a field and History, as the real page makes them, with when
// each holds something. While the author writes the four are away, but never one that waits, asks or tells. A control
// or a line that isn't in the list fails here: say in it when it holds something.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { mountPanelAway } from './panel-away.js';

const ACTS = 'never: it acts as it is pressed', GOES = 'it leads elsewhere, and holds nothing';
const FIELD = 'while its words are wrong, or not on the page yet', LAYOUT = 'until Apply layout', ROW = 'until Apply';
/** Each control by its name. @type {Record<string, Record<string, string>>} */
const CONTROLS = {
  panel: {
    'Go to Check page': GOES, 'Show document field': GOES, Details: GOES, Layout: GOES,
    'Delete block': ACTS, 'Move up': ACTS, 'Move down': ACTS,
    'Choose image…': 'while the photo is being read', 'Image file': 'as Choose image…',
    'Use a web address': GOES, Cancel: ACTS, 'Use # as the link target': ACTS, 'Use #welcome as the link target': ACTS,
    Heading: FIELD, Level: FIELD, 'Link target': FIELD, Text: FIELD, 'Image URL': FIELD, 'Alt text': FIELD,
    Caption: FIELD, 'Link text': FIELD, 'Link URL': FIELD, 'Link to a heading': ACTS, Title: FIELD, Body: FIELD,
    Figure: FIELD, Label: FIELD, Attribution: FIELD,
    'Use the old description': 'while it asks', 'Keep description': 'while it asks', 'Keep caption': 'while it asks',
    'Remove caption': 'while it asks', Apply: 'while it can be pressed',
    Row: LAYOUT, Column: LAYOUT, 'Row span': LAYOUT, 'Column span': LAYOUT, Layer: LAYOUT, 'Focal X (%)': LAYOUT,
    'Focal Y (%)': LAYOUT, 'Apply layout': 'while it can be pressed', 'Pin frame': ACTS,
    'Reset to derived layout': ACTS,
  },
  proof: {},
  fill: {
    'Document field': 'while a field is chosen and the block is not filled from it',
    'Fill this block': 'while it can be pressed', 'Add field back': 'while the field is gone', Pick: ACTS,
    'Stop filling this block': ACTS, 'Field name': 'while it has words', 'Field title': 'while it has words',
    'Field type': 'while another type than the given one is picked', 'Use suggested field': ACTS,
    'Add field and fill this block': 'as the name, the title and the type', 'Edit paragraph': ACTS,
    'Lead paragraph': ACTS,
  },
  history: { 'Restore revision': 'never: the standalone page has it hidden' },
};
const TOLD = 'while it has words', STANDS = 'never: it says how things are, before and after the text too';
/** Each line that is read out, by its slot, its id or its place. @type {Record<string, Record<string, string>>} */
const LINES = {
  panel: {
    'agility-inspector-edit-status': TOLD, 'agility-block-errors': TOLD, 'agility-address-note': TOLD,
    'field-error': TOLD, 'field-description': TOLD, 'agility-place-said': TOLD, 'agility-list-note': TOLD,
    'agility-form-note': TOLD, 'agility-picture-note': 'while it has a button: without, it only waits for words',
    'agility-place-status': STANDS,
  },
  proof: { 'proof-status': 'when it says anything but Not checked yet' },
  fill: { 'agility-current-binding': STANDS, 'agility-field-limit': STANDS, 'agility-field-kept': TOLD,
    'div > div[status]': TOLD,
    'section > p[status]': TOLD, 'div > span[status]': TOLD },
  history: { 'section > div[status]': TOLD },
};

const LINE = '[role=status], [role=alert], [aria-live]';
const CONTROL = '[data-slot$=button], [data-slot=select-trigger], [data-slot=checkbox], [data-slot=switch], '
  + 'input, textarea';
/** @param {Element} node */
const lineName = (node) => /** @type {HTMLElement} */ (node).dataset.slot
  || (node.id.startsWith('agility-') ? '' : node.id)
  || `${node.parentElement?.localName} > ${node.localName}[${node.getAttribute('role')}]`;
/** @param {Element} node */
const controlName = (node) => node.closest('[aria-label]:not(section, [role=group])')?.getAttribute('aria-label')
  || node.closest('ui-field')?.querySelector('ui-field-label')?.textContent?.trim() || node.textContent?.trim() || '';

const LIST = { type: 'list', items: ['One', 'Two'] };
const FORM = { type: 'form', title: 'Sign up', questions: [{ kind: 'short', prompt: 'Name' }] };
/** What List and Form have for each of their rows, beside the panel's own. */
const ROWS = new RegExp('^(Item|Question|Option|Choice|Add|Move|Remove|Start|Numbered|Ordered|Required|Kind|Type'
  + '|Prompt|Submit|Button|Intro|Description|Help|Form|Order|Placeholder)');

/** @param {import('node:test').TestContext} t @param {Record<string, object>} [set] */
function open(t, set) {
  const i = wholePage(t, set), { doc, editor, parts } = i;
  mountPanelAway({ doc, editor, inspector: i.aside });
  /** @param {string} [id] */
  const begin = async (id = 'p1') => {
    if (editor.selected[0] !== id) editor.focusBlock(id);
    doc.querySelector(`[data-block-id=${id}]`)?.dispatchEvent(
      new CustomEvent('dblclick', { bubbles: true, cancelable: true }));
    await sleep(5);
    ok(doc.querySelector('[data-slot=agility-text], [aria-label="Edit paragraph"][role=group]'), 'a text is open');
  };
  return { ...i, begin,
    seen: () => Object.entries(parts).filter(([, part]) => part.style.visibility !== 'hidden')
      .map(([which]) => which).join() };
}

test('every control and line is in the list', async (t) => {
  /** @type {string[]} */ const missing = [];
  for (const set of [{}, { h1: LIST }, { h1: FORM }]) {
    const i = open(t, set);
    for (const { id } of i.editor.section.blocks) {
      i.select(id);
      await sleep(1);
      for (const [which, part] of Object.entries(i.parts)) {
        for (const node of part.querySelectorAll(CONTROL)) {
          const name = controlName(node), row = node.closest('[data-block-type=list], [data-block-type=form]');
          if (row ? !ROWS.test(name) && !(name in CONTROLS[which]) : !(name in CONTROLS[which])
            && !/^(Use “|Use #|Add field “)/.test(name)) missing.push(`${which}: ${name}`);
        }
        for (const node of part.querySelectorAll(LINE)) {
          if (!(lineName(node) in LINES[which])) missing.push(`${which}: line ${lineName(node)}`);
        }
      }
    }
  }
  deepEqual([...new Set(missing)], []);
});

test('every line that tells something keeps its part, as soon as it has words', async (t) => {
  const told = new Set();
  for (const set of [{}, { h1: LIST }, { h1: FORM }]) {
    const i = open(t, set), { doc, editor, parts } = i;
    for (const { id } of editor.section.blocks) {
      i.select(id);
      await sleep(1);
      const text = doc.createElement('p');
      text.dataset.slot = 'agility-text';
      editor.append(text);
      await sleep(1);
      equal(i.seen(), '', `${id}: nothing waits`);
      for (const [which, part] of Object.entries(parts)) for (const line of part.querySelectorAll(LINE)) {
        const node = /** @type {HTMLElement} */ (line), name = lineName(node), when = LINES[which][name];
        if (node.parentElement?.closest('[hidden]') || (when !== TOLD && when !== STANDS)) continue;
        const { hidden } = node, was = [...node.childNodes];
        node.hidden = false;
        node.replaceChildren('It was not added.');
        await sleep(1);
        equal(i.seen(), when === TOLD ? which : '', `${id}: ${name}`);
        node.replaceChildren(...was);
        node.hidden = hidden;
        await sleep(1);
        told.add(name);
      }
      text.remove();
    }
  }
  // In Layout, which is closed here: the same rule.
  const shut = ['agility-place-said', 'agility-place-status'];
  deepEqual(Object.values(LINES).flatMap((lines) => Object.entries(lines)).filter(([name, when]) =>
    (when === TOLD || when === STANDS) && !told.has(name) && !shut.includes(name)).map(([name]) => name), []);
});

/** @param {ReturnType<typeof open>} i @param {string} label @param {string} value */
function pick(i, label, value) {
  const select = /** @type {any} */ (i.parts.fill.querySelector(`ui-select[aria-label="${label}"]`));
  ok(!value || select.items.some((/** @type {{ value: string }} */ item) => item.value === value), 'it is offered');
  select.value = value;
  select.dispatchEvent(new Event('valuechange', { bubbles: true }));
}
/** @param {ReturnType<typeof open>} i @param {string} label @param {string} value */
function write(i, label, value) {
  const box = /** @type {HTMLInputElement} */ (i.parts.fill.querySelector(`input[aria-label="${label}"]`));
  box.value = value;
  box.dispatchEvent(new Event('input', { bubbles: true }));
}
/** @type {[string, string, (i: ReturnType<typeof open>) => void, string?][]} */
const HOLDS = [
  ['a check that runs', 'proof', ({ proof }) => proof.showProof('Checking', 'Checking Web at 5 widths…')],
  ['a check that has answered', 'proof', ({ proof }) => proof.showProof('Couldn’t check', 'Try again.')],
  ['what to do after a publish request', 'proof', ({ proof }) => proof.showNext('Ask for a review.')],
  ['a field that is chosen, and the block not filled from it', 'fill', (i) => pick(i, 'Document field', 'words')],
  ['a name for a new field', 'fill', (i) => write(i, 'Field name', 'intro_two')],
  ['a name that is taken', 'fill', (i) => write(i, 'Field name', 'words')],
  ['a title for a new field', 'fill', (i) => write(i, 'Field title', 'Intro two')],
  ['another type for a new field', 'fill', (i) => pick(i, 'Field type', 'text'), 'h1'],
];
for (const [what, which, make, id = 'p1'] of HOLDS) {
  test(`it stays: ${what}, before the text is opened and while it is open`, async (t) => {
    const before = open(t);
    before.select(id);
    make(before);
    await sleep(1);
    await before.begin(id);
    equal(before.seen(), which);
    const during = open(t);
    await during.begin(id);
    equal(during.seen(), '');
    make(during);
    await sleep(5);
    equal(during.seen(), which);
  });
}

test('it stays: a question about what the field holds', async (t) => {
  const i = open(t);
  i.editor.values = { words: 'It has words.' };
  i.select('p1');
  pick(i, 'Document field', 'words');
  await sleep(1);
  i.press('Fill this block');
  const asks = /** @type {Element} */ (i.parts.fill.querySelector('[aria-label="Existing field content"]'));
  ok(asks.childElementCount);
  pick(i, 'Document field', ''); // so that only the question is left
  await i.begin();
  ok(asks.childElementCount, 'it still asks');
  equal(i.seen(), 'fill');
});

test('after an edit Proof is Not checked yet again, and away', async (t) => {
  const i = open(t);
  i.proof.showProof('Not checked yet', 'Draft changed since the last check. Run Check page again.');
  await i.begin();
  equal(i.seen(), '');
});

test('a field that is gone is told while the author writes', async (t) => {
  const i = open(t, { h1: { binding: { field: 'old' } } });
  i.select('h1');
  const text = i.doc.createElement('p');
  text.dataset.slot = 'agility-text';
  i.editor.append(text);
  await sleep(1);
  equal(i.seen(), 'fill');
});

test('History has nothing to answer in the standalone editor', async (t) => {
  const i = open(t);
  i.select('h1');
  i.type('level', '3');
  i.box('level').blur();
  ok(i.steps.length);
  equal(i.parts.history.querySelectorAll('li').length > 0, true);
  equal(i.parts.history.querySelectorAll('[data-slot$=button]:not([hidden] *)').length, 0);
});
