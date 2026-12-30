import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { formBoxes, formPatch } from '../core/form-content.js';
import { arrangeQuestions } from '../core/form-questions.js';
import { planMailPreview } from '../core/mail-preview.js';
import { starterNotes, starterText } from '../core/starter-words.js';
import { createM1Page } from '../model/m1-page.js';
import { publishNote } from './proof-headline.js';
import { proofNoteShows } from './proof-note-shows.js';
import { readerNotes } from './standalone-proof.js';
import { createSurfaceParity } from './surface-parity-checks.js';

const FIRST = 'form-group-form-1-response-1';
const LINE = 'Form “Visit” still has the starter question “Your response”.';
const NEXT = ' Write your own before you publish.';
const NAME = { id: 'form-group-form-1-question-abcdefghij', type: 'text', prompt: 'Name' };

function inserted(doc = {}) {
  const { state, blockIds: [id] } = instantiateTemplate('form-group', {
    section: createM1Page(), schema: { type: 'document', fields: [] }, doc,
  });
  const form = state.section.blocks.find((block) => block.id === id);
  ok(form);
  const set = formPatch(form, { 'form-title': 'Visit', 'form-intro': 'Choose a date.' });
  const questions = arrangeQuestions(/** @type {unknown[]} */ (form.questions), [0, NAME]);
  return { ...form, ...set, questions };
}

test('Check page and both previews point to the question left beside Name, and publish counts the form once', () => {
  const form = inserted(), blockId = form.id, fix = 'form-label-0';
  const section = { id: 's', type: 'section', blocks: [form] };
  deepEqual(formBoxes(form, []).filter((box) => box.required).map(({ name, value }) => [name, value]),
    [[fix, 'Your response'], ['form-label-1', 'Name'], ['form-submit', 'Submit']]);
  const { starters, email, tui } = createSurfaceParity(section)();
  deepEqual(proofNoteShows({ starters }, new Map([[blockId, 'Visit']])),
    [{ blockId, message: LINE + NEXT, fix, fieldIndex: undefined }]);
  for (const preview of [email, tui]) {
    deepEqual(preview.differences.filter((row) => row.message === 'Still uses starter words.'),
      [{ blockId, message: 'Still uses starter words.', fix, fieldIndex: undefined,
        groups: undefined, stops: undefined }]);
  }
  equal(publishNote(0, readerNotes(/** @type {any} */ ({ section }))),
    'Checked: 1 block with starter words. It doesn’t block publishing. '
    + 'Your site publishes it; this local copy of the editor doesn’t, so nothing was sent.');
});

test('Show follows a moved question by stored index even when the first response id was taken', () => {
  const form = inserted({ [FIRST]: 'Reserved' });
  const moved = { ...form, questions: arrangeQuestions([null, ...form.questions], [2, 1]) };
  deepEqual(moved.questions, [null, NAME,
    { id: 'form-group-form-1-response-2', type: 'text', prompt: 'Your response' }]);
  const fix = 'form-label-2';
  equal(formBoxes(moved, []).find((box) => box.name === fix)?.value, 'Your response');
  deepEqual(starterNotes([{ ...moved, ...formPatch(moved, { [fix]: 'When?' }) }]), []);
  deepEqual(starterNotes([moved]).map((note) => [note.alone, note.fix, note.fieldIndex]), [[LINE, fix, undefined]]);
});

test('an author’s matching words stay quiet and existing title and intro targets keep priority', () => {
  const form = inserted(), response = { id: FIRST, type: 'text', prompt: 'Your response' };
  deepEqual(form.questions, [response, NAME]);
  for (const question of [{ ...NAME, prompt: response.prompt }, { ...response, id: 'form-group-form-2-response-1' },
    { ...response, type: 'yesno' }, { ...response, prompt: 'When?', label: response.prompt },
    { ...response, prompt: '', label: response.prompt }, { ...response, id: FIRST + 'x' }]) {
    deepEqual(starterNotes([{ ...form, questions: [question] }]), []);
  }
  const title = { ...form, title: 'Form title' }, intro = { ...form, intro: 'Add form instructions.' };
  deepEqual(starterNotes([title, intro, { ...intro, title: title.title }]).map((note) => note.fix),
    ['form-title', 'form-intro', undefined]);
});

test('the question leaves the author’s email preview text and the published questions in place', () => {
  const block = { ...inserted(), intro: '', text: 'Choose a date.' };
  const { preheader, envelope } = planMailPreview({ id: 's', type: 'section', blocks: [block] }).checkpoint;
  equal(preheader.text, 'Choose a date.');
  equal(envelope.multipart.plainText.body, 'Choose a date.\n\nVisit\nChoose a date.\n'
    + 'Your response: —\nName: —\nOpen the page to see this form.');
  equal(starterText(starterNotes([block])), LINE + NEXT);
});

test('a question leaves three existing Show buttons, even when all three belong to checked lists', () => {
  const form = inserted();
  const hero = [{ id: 'h', type: 'heading', heading: 'Introduce your page' },
    { id: 'p', type: 'paragraph', text: 'Explain what readers will find here.' },
    { id: 'a', type: 'action', label: 'Name this link', href: 'https://example.com/' }];
  const lists = ['a', 'b', 'c'].map((id) => ({ id, type: 'list', items: [{ text: 'Second point', checked: true }] }));
  for (const blocks of [hero, lists]) {
    const names = new Map([form, ...blocks].map(({ id }) => [id, id]));
    const before = proofNoteShows({ starters: starterNotes(blocks) }, names);
    equal(before.length, 3);
    deepEqual(proofNoteShows({ starters: starterNotes([form, ...blocks]) }, names),
      [{ blockId: form.id, message: LINE, fix: 'form-label-0', fieldIndex: undefined }, ...before]);
  }
});
