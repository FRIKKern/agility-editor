import { deepEqual, equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { readDraftBody } from '../../scripts/lib/draft.mjs';
import { displayBlock, readerGap } from '../model/bound-display.js';
import { createM1Page } from '../model/m1-page.js';
import { goneWords } from '../model/missing-field.js';
import { blockNames } from './block-name.js';
import { createFieldLedger } from './field-ledger.js';
import { bindingNote } from './inspector-field.js';
import { createSurfaceParity } from './surface-parity-checks.js';
import { proofNoteText } from './surface-parity-words.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const GONE = 'A block is filled from “intro”, which the document no longer has. Readers won’t see it.';
const BLOCK = { id: 'p', type: 'paragraph', text: 'Hello', binding: { field: 'intro' } };
const page = (blocks) => ({ ...createM1Page(), blocks });

test('a block bound to a field the list lacks names that field in quotes and says it is gone', () => {
  equal(goneWords('intro'), 'This block is filled from “intro”, which the document no longer has.');
  deepEqual(readerGap(BLOCK, {}, []), { message: 'The document no longer has this field. Readers won’t see it.',
    alone: GONE, kind: 'empty-binding' });
  // A listed field with no value keeps its words, and a host with no list has nothing missing.
  const listed = [{ name: 'intro', title: 'Intro' }];
  equal(readerGap(BLOCK, {}, listed).alone, 'Intro has no value yet. Readers won’t see it.');
  equal(readerGap(BLOCK).alone, 'intro has no value yet. Readers won’t see it.');
});

test('Check page, Email and Terminal name the missing field as the inspector does', () => {
  const section = page([{ id: 'h', type: 'heading', level: 1, text: 'Welcome' }, BLOCK]);
  const parity = createSurfaceParity(section, [])(80);
  equal(proofNoteText(parity, 80).split('\n')[0], GONE);
  const message = 'The document no longer has this field. Readers won’t see it.';
  const gap = { blockId: 'p', message, fix: 'binding' };
  deepEqual(parity.email.differences.find(({ blockId }) => blockId === 'p'), gap);
  deepEqual(parity.tui.differences.find(({ blockId }) => blockId === 'p'), gap);
  // Email and Terminal put the block's name before those words: the field, as the author wrote it.
  const names = blockNames([BLOCK], ({ id }) => id, {}, [{ name: 'intro', title: 'intro' }], parity.gaps);
  equal(names.get('p'), '“intro”');
  const kept = createSurfaceParity(section, [{ name: 'intro', title: 'Intro' }])(80);
  equal(blockNames([BLOCK], ({ id }) => id, {}, [{ name: 'intro', title: 'Intro' }], kept.gaps).get('p'), 'Intro');
});

test('a sent list that drops a field the draft had keeps it out; a new binding still gets its field', () => {
  const section = createM1Page();
  section.blocks[1].binding = { field: 'intro' };
  const intro = { name: 'intro', title: 'Intro', type: /** @type {const} */ ('string') };
  const recovered = [{ name: 'intro', title: 'intro', type: 'string' }];
  deepEqual(readDraftBody({ section, fields: [] }, [intro], createM1Page()), { section, fields: [] });
  // Still missing at the next save: the stored section was filled from it and the list lacked it.
  deepEqual(readDraftBody({ section, fields: [] }, [], section).fields, []);
  deepEqual(readDraftBody({ section, fields: [] }, [], createM1Page()).fields, recovered);
  deepEqual(readDraftBody(section, [], section).fields, recovered, 'a body without a list keeps the old rule');
  // A listed field that does not fit still refuses the save.
  const wrong = readDraftBody({ section, fields: [{ name: 'intro', title: 'Intro', type: 'image' }] }, []);
  match(wrong.error ?? '', /^Block "p1" has an invalid binding/);
});

test('a field the host takes back out is not brought back by the next edit', () => {
  const ledger = createFieldLedger();
  const intro = { name: 'intro', title: 'Intro', type: /** @type {const} */ ('string') };
  const section = page([BLOCK]);
  ledger.note([], [intro]);
  // Add field back's Undo: the block stays bound, the host takes the field out.
  ledger.note([intro], []);
  deepEqual(ledger.settle([], section, 'undo'), []);
  deepEqual(ledger.settle([], section, undefined), []);
  // Redo puts it back through the host's list again.
  ledger.note([], [intro]);
  deepEqual(ledger.settle([intro], section, 'redo'), [intro]);
});

test('the canvas and Block content name a missing field in quotes, and a listed one as before', () => {
  equal(displayBlock(BLOCK, {}, []).text, '[“intro”: the document no longer has this field]');
  equal(displayBlock(BLOCK, {}, [{ name: 'intro', title: 'Intro' }]).text, '[Intro: no value yet]');
  equal(displayBlock(BLOCK).text, '[intro: no value yet]', 'a host with no list has nothing missing');
  const note = new JSDOM('').window.document.createElement('p');
  const end = '. Stop filling this block to edit these words here.';
  bindingNote(note, 'intro', [], '');
  equal(note.textContent, `Filled from “intro”, which the document no longer has${end}`);
  bindingNote(note, 'page.words', [], '');
  equal(note.textContent, `Filled from “page.words”, which the document no longer has${end}`);
  bindingNote(note, 'intro', [{ name: 'intro', title: 'Intro' }], '');
  equal(note.textContent, `Filled from Intro${end}`);
});

test('a save that names a bound field as missing keeps it out, as an Undo of Stop filling sends it', () => {
  const section = createM1Page();
  section.blocks[1].binding = { field: 'intro' };
  // Stored after Stop filling: no binding and no field. The Undo binds the block again and names the field.
  deepEqual(readDraftBody({ section, fields: [], missing: ['intro'] }, [], createM1Page()), { section, fields: [] });
  deepEqual(readDraftBody({ section, fields: [] }, [], createM1Page()).fields.map(({ name }) => name), ['intro'],
    'unnamed, a new binding still gets its field');
  const ledger = createFieldLedger();
  ledger.settle([], section, 'undo');
  deepEqual(ledger.gone, ['intro']);
  ledger.settle([], section, undefined);
  equal(ledger.gone, undefined);
});
