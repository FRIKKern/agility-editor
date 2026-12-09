import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { CONTROLS } from '../ops/tui-cells.js';
import { formDetail, wrapWords } from '../ops/tui-form.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { project } from './tui-preview-panel.js';

const WALK = 'Will you join the long autumn walk from the old station to the harbour this year?';
const form = { id: 'rsvp', type: 'form', kind: 'questionnaire', submit: { label: 'Send RSVP', href: '/rsvp' },
  questions: [
    { id: 'q1', type: 'text', prompt: 'Your name' },
    { id: 'q2', type: 'yesno', prompt: WALK },
    { id: 'q3', type: 'single', prompt: 'Meal:', options: ['Fish', 'Vegetarian'] },
  ] };
const section = { type: 'section', id: 'invite',
  layout: { mode: 'place', grid: {}, frames: { wide: { cols: 24, ref: true, places: {} } } },
  blocks: [{ id: 'title', type: 'heading', text: 'Garden party', level: 2 }, form] };

test('Terminal frames a form as a field list with its submit row and destination, at 80, 100 and 120', () => {
  deepEqual(formDetail(form), [
    `Your name: [ — ]\n${WALK} [ Yes / No ]\nMeal: [ Fish / Vegetarian ]`,
    '[ Send RSVP ] → /rsvp',
  ]);
  for (const cols of [80, 100, 120]) {
    const { panes, blocks, plan } = project(/** @type {any} */ (section), { cols, readOnly: true }, undefined);
    const frame = renderTuiFrame(panes, { cols, focusId: plan.focusOrder[0] });
    deepEqual(validateTuiFrame(frame, cols, { blocks, focusId: plan.focusOrder[0] }), [], `${cols} cols`);
    const rows = frame.split('\n').map((line) => line.slice(2, -2).trimEnd());
    const at = rows.indexOf('data-block-id="rsvp"');
    equal(rows[at + 1], '  Form', 'named by its canvas label, never its id');
    equal(rows.slice(at + 1).some((row) => row.includes('rsvp') && !row.includes('/rsvp')), false);
    equal(rows.includes('  Your name: [ — ]'), true);
    equal(rows.includes('  [ Send RSVP ] → /rsvp'), true);
  }
});

test('form detail keeps controls out of an 80-column Terminal frame', () => {
  const annotated = {
    ...form, intro: 'Tell\u001b us', submit: { ...form.submit, label: 'Send\u001b\u0007\u202eRSVP' },
    questions: [{ prompt: 'Your\u001b\u0007\u202ename:', options: ['First\u001bname', 'Last\u0007\u202ename'] }],
  };
  const cols = 80;
  const { panes, blocks, plan } = project(/** @type {any} */ ({ ...section, blocks: [annotated] }),
    { cols, readOnly: true }, undefined);
  const focusId = plan.focusOrder[0];
  const frame = renderTuiFrame(panes, { cols, focusId });
  equal(frame.split('\n').some((line) => CONTROLS.test(line)), false);
  deepEqual(validateTuiFrame(frame, cols, { blocks, focusId }), []);
  equal(frame.includes('Tell us'), true);
  equal(frame.includes('Your name: [ First name / Last name ]'), true);
  equal(frame.includes('[ Send RSVP ] → /rsvp'), true);
});

test('form rows wrap at words, continuing one cell in; a word wider than the pane still breaks', () => {
  deepEqual(wrapWords('Meal: [ Fish / Vegetarian ]', 14), ['Meal: [ Fish /', ' Vegetarian ]']);
  deepEqual(wrapWords('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  deepEqual(wrapWords('ab abcdefghij', 4), ['ab', ' abc', 'defg', 'hij']);
  const rows = wrapWords('Will you join the long autumn walk from the old station?', 20);
  equal(rows.join(''), 'Will you join the long autumn walk from the old station?');
  equal(rows.every((row) => row.length <= 20), true);
  equal(formDetail({ id: 'x', type: 'form', href: 'https://example.test/a​b' })?.at(-1), '[ Submit ]');
  equal(formDetail({ id: 'p', type: 'paragraph' }), null);
});
