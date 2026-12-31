// The words that name a block's bound field when the document no longer has it, beyond the canvas box and Block
// content (missing-field.test.mjs): the canvas block's own note, the Stop filling step, and Proof's heading warning.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { readerProofNotes } from '../../scripts/lib/dev-live-page.mjs';
import { boundNote } from '../canvas/bound-note.js';
import { createM1Page } from '../model/m1-page.js';
import { stoppedLabel } from './binding-mount.js';

const BLOCK = { id: 'p', type: 'paragraph', text: 'Hello', binding: { field: 'intro' } };

test('the canvas note, also said by Enter or F2, names a missing field in quotes, and a listed one as before', () => {
  const said = 'Filled from “intro”, which the document no longer has. '
    + 'Stop filling this block to edit these words.';
  equal(boundNote(BLOCK, []), said);
  equal(boundNote(BLOCK, [], true), said, 'the hover says the same');
  equal(boundNote(BLOCK, [{ name: 'intro', title: 'Intro' }]), 'Filled from Intro: edit the field, not the canvas');
  equal(boundNote(BLOCK), 'Filled from intro: edit the field, not the canvas', 'no list, nothing missing');
});

test('Stop filling a block whose field is missing names the step by the field in quotes', () => {
  equal(stoppedLabel('intro', []), 'Stopped filling from “intro”');
  equal(stoppedLabel('intro', [{ name: 'intro', title: 'Intro', type: 'text' }]), 'Stopped filling from Intro');
});

test('Proof names a missing field in quotes when its heading leaves a gap in readers’ levels', () => {
  const section = { ...createM1Page(), blocks: [{ id: 'h1', type: 'heading', level: 1, heading: 'Top' },
    { id: 'h2', type: 'heading', level: 2, heading: 'Gone', binding: { field: 'intro' } },
    { id: 'h3', type: 'heading', level: 3, heading: 'Below' }] };
  const measured = [{ id: 'h1', kind: 'heading', level: 1 }, { id: 'h3', kind: 'heading', level: 3 }];
  deepEqual(readerProofNotes({ section, fields: [] }, measured, true).headingWarnings,
    ['A heading is filled from “intro”, which the document no longer has. Readers’ headings jump from level 1 to '
      + 'level 3. Give it a fallback.']);
  const listed = readerProofNotes({ section, fields: [{ name: 'intro', title: 'Intro' }] }, measured, true);
  deepEqual(listed.headingWarnings,
    ['Intro has no value yet, so readers’ headings jump from level 1 to level 3. Give it a fallback.']);
});

test('Proof names a missing field in quotes when the page’s only heading is filled from it', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title' };
  deepEqual(readerProofNotes({ section, fields: [] }, [], false).headingWarnings,
    ['A heading is filled from “title”, which the document no longer has. The live page has no heading. '
      + 'Give it a fallback.']);
});
