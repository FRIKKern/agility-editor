// The field decides what a reader sees, never what its text looks like (src/model/block-fields.js). Each content field
// of each known type shows its words exactly on every surface. A type or a field this editor doesn't know reaches the
// author, in the editor and on Check page, and no reader, however it is wrapped. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { proofNoteText } from '../src/chrome/surface-parity-words.js';
import { instantiateTemplate, listBlockTemplates } from '../src/core/block-templates.js';
import { fieldsOfType } from '../src/model/block-fields.js';
import { createM1Page } from '../src/model/m1-page.js';
import { hiddenParts, readerParts } from '../src/model/reader-parts.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { contentFields } from '../test-support/block-fields.mjs';
import { editorOf, emailOf, EXAMPLES, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

/** Words of every kind a filter would take for something else. */
const ODD = '$9.99/$14.99 [1] first_last@example.com task:12 {"a":1} /img/a.png 0f8fad5bd9cb469fa16570867728950e';
/** Gaps from before this change, with a task of their own: Web draws a Hero's heading and Cards' words alone, and
 * Terminal a Hero's text without its heading. */
const GAPS = { hero: /^heading|^slots|^media|^action/, cards: /media|action/ };
/** Drawn from its field alone, so without one Email has nothing to send. */
const NEEDS_FIELD = 'field-bound';

test('each content field of each known type shows its words exactly, on every surface', () => {
  const fields = contentFields(ODD).filter(({ type, field }) => type !== NEEDS_FIELD && !GAPS[type]?.test(field));
  assert.ok(fields.length > 200, `${fields.length} fields`);
  const failed = fields.flatMap(({ type, field, block }) => [block, { type: 'section', blocks: [block] }]
    .flatMap((held, inside) => Object.entries(SURFACES).flatMap(([surface, draw]) => {
      let text;
      try { text = draw(pageOf(held)); } catch (error) { text = `threw ${error.message}`; }
      // A heading in a table cell or a pane's title may stand on more rows, never with other words.
      const place = `${type} ${field}${inside ? ' in a section' : ''}, ${surface}`;
      return missing(text, [ODD]).length ? [`${place}: ${text}`] : [];
    })));
  assert.deepEqual(failed.map((line) => line.slice(0, 160)).slice(0, 12), [], `${failed.length} fail`);
});

test('the table names every field of the type contracts, and nothing in the 46 examples is unknown', () => {
  for (const [type, { fields }] of Object.entries(TYPE_CONTRACTS)) {
    for (const field of fields) {
      // The one contract field no surface but a blockquote shows: its author is told.
      if (type === 'quote' && field === 'cite') continue;
      const kind = field.split('.').reduce((shape, name) => shape?.[name], /** @type {any} */ (fieldsOfType(type)));
      assert.ok(kind, `${type} ${field}`);
    }
  }
  for (const [name, { block }] of Object.entries(EXAMPLES)) {
    const { parts, cut } = hiddenParts(block);
    const unknown = parts.filter(({ at, lines: [{ text }] }) =>
      !/source/.test(at) || !/^(?:commit|task|paper):/.test(text));
    assert.deepEqual([unknown, cut], [[], false], name);
  }
});

test('nothing this editor writes itself is unknown: its start page and each template', () => {
  const start = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } }, { blocks } = start.section;
  const made = listBlockTemplates().flatMap(({ id }) => instantiateTemplate(id, start).state.section.blocks);
  assert.ok(made.length > blocks.length * 5);
  for (const block of [...blocks, ...made]) {
    assert.deepEqual(hiddenParts(block).parts, [], block.type);
    assert.equal(readerParts(block).shown, block, 'drawn as it is stored');
  }
});

const NOTE = 'Ask legal before we publish this', inline = (/** @type {string} */ value) => [{ type: 'text', value }];
const known = { type: 'paragraph', text: 'Kept words' };
/** An unknown type with the note in it. @type {Record<string, any>} */
const UNKNOWN = { 'a field': { text: NOTE }, 'a title': { title: NOTE }, 'a list': { items: [NOTE] },
  'a run': { content: inline(NOTE) }, 'a record': { items: [{ label: NOTE }] },
  'a wrapped record': { slots: { body: { text: NOTE } } },
  'two runs': { content: [...inline('Ask legal '), ...inline('before we publish this')] },
  'a link': { content: [{ type: 'link', href: 'https://example.com/', children: inline(NOTE) }] },
  'a known block': { blocks: [{ type: 'paragraph', text: NOTE }] }, 'a note field': { note: NOTE },
  'a fallback': { binding: { field: 'none', fallback: NOTE } } };
/** The places an unknown block can stand in a known one. @type {Record<string, (block: any) => any>} */
const PLACES = {
  'on the page': (block) => block, 'in a section': (block) => ({ type: 'section', blocks: [known, block] }),
  'two sections in': (block) => ({ type: 'section', blocks: [known, { type: 'section', blocks: [block] }] }),
  'in a column': (block) => ({ type: 'columns', columns: [[known], [block]] }),
  'in a step': (block) => ({ type: 'steps', steps: [{ title: 'Kept words', blocks: [block] }] }),
  'in a tab': (block) => ({ type: 'tabs', tabs: [{ label: 'Kept words', blocks: [block] }] }),
  'in a fold': (block) => ({ type: 'expandable', summary: 'Kept words', blocks: [block] }),
  'in a card': (block) => ({ type: 'card', slots: { title: 'Kept words', body: [block] } }),
  'as a card': (block) => ({ type: 'cards', items: [{ title: 'Kept words' }, block] }),
  'in cards': (block) => ({ type: 'cards', items: [{ title: 'Kept words', text: [block] }] }),
  'in a callout': (block) => ({ type: 'callout', title: 'Kept words', slots: { body: [known, block] } }),
  'in a list item': (block) => ({ type: 'list', items: [{ text: 'Kept words', children: [block] }] }),
  'as a list item': (block) => ({ type: 'list', items: ['Kept words', block] }),
  'in a cell': (block) => ({ type: 'table', rows: [['Kept words', block]] }),
  'as a figure’s child': (block) => ({ type: 'figure', caption: 'Kept words', child: block }),
  'in a line': (block) => ({ type: 'paragraph', content: [...inline('Kept words '), block] }),
  'in a rich value': (block) => ({ type: 'paragraph', text: { blocks: [known, block] } }),
  'in a lead paragraph': (block) => ({ type: 'ingress', content: [...inline('Kept words '), block] }),
  'as a heading’s words': (block) => ({ type: 'section', title: 'Kept words',
    blocks: [{ type: 'heading', text: [block] }] }),
};

/** Everything a reader gets, tags and attributes too. @param {any} page @returns {Record<string, () => string>} */
const readers = (page) => ({ 'published page': () => renderPageShape(page).html, email: () => emailOf(page),
  '/live': () => renderLive({ ...page, section: page.sections[0] }, 'wide', []),
  'email, text part': () => SURFACES['email, text part'](page), terminal: () => SURFACES.terminal(page) });
const checkPage = (/** @type {any} */ page) => createSurfaceParity(page.sections[0], page.fields, page.values)();

/** @param {any} block @param {RegExp} hidden @param {boolean} kept @returns {string[]} what is wrong */
function wrong(block, hidden, kept) {
  const page = pageOf(block), out = [];
  for (const [surface, draw] of Object.entries(readers(page))) {
    let text;
    try { text = draw(); } catch (error) { text = `threw ${error.message}`; }
    const leak = hidden.exec(text);
    if (leak) out.push(`${surface}: …${text.slice(Math.max(0, leak.index - 60), leak.index + 60)}`);
    else if (/^threw/.test(text) || (kept && !/Kept words/.test(text))) out.push(`${surface}: ${text.slice(0, 160)}`);
  }
  if (!editorOf(page).includes(NOTE)) out.push(`the author sees: ${editorOf(page)}`);
  const parity = checkPage(page), shown = proofNoteText(parity, 80), { hidden: listed = [] } = parity;
  const said = listed.every(({ message, blockId }) => blockId === 'old' && shown.includes(message));
  if (!listed.length || !said) out.push(`Check page: ${shown}`);
  return out;
}

for (const [place, hold] of Object.entries(PLACES)) {
  test(`a block of a type nobody knows, ${place}, reaches its author and no reader`, () => {
    const failed = Object.entries(UNKNOWN).flatMap(([what, holds]) =>
      wrong(hold({ type: 'x-odd', ...holds }), /legal|publish this|x-odd|X odd/i, place !== 'on the page')
        .map((line) => `the note in ${what}, ${line}`));
    assert.deepEqual(failed.slice(0, 8), [], `${failed.length} fail`);
  });
}

test('a whole block nobody knows gives readers the neutral line alone, at any level', () => {
  const odd = { type: 'x-odd', title: NOTE };
  for (const block of [odd, { type: 'section', blocks: [odd] }]) {
    for (const [surface, draw] of Object.entries(SURFACES)) {
      if (surface === 'editor') continue;
      assert.equal(draw(pageOf(block)).trim(), 'This part of the page can’t be shown here.', surface);
    }
  }
});

test('a field nobody knows, on any known type and on any row or run in it, reaches its author and no reader', () => {
  const failed = [];
  for (const { type, field, block } of contentFields('Kept words')) {
    if (type === NEEDS_FIELD || GAPS[type]?.test(field)) continue;
    const inside = (/** @type {any} */ value) => {
      if (Array.isArray(value)) value.forEach(inside);
      else if (value && typeof value === 'object') {
        Object.values(value).forEach(inside);
        // A gauge has a note of its own, which is content.
        Object.assign(value, { internalNote: inline(NOTE), remark: NOTE },
          type !== 'gauge-list' && { note: NOTE });
      }
    };
    inside(block);
    failed.push(...wrong(block, /legal|publish this|internalNote|remark/, true).map((line) =>
      `${type} ${field}, ${line}`));
  }
  assert.deepEqual(failed.slice(0, 8), [], `${failed.length} fail`);
});

test('the editor names each field beside its words, and Check page names the block and the field', () => {
  const noted = { type: 'paragraph', text: 'Welcome', internalNote: NOTE, review: { by: 'Sam Example', done: false } };
  const text = editorOf(pageOf(noted));
  assert.match(text, /^WelcomeReaders don’t see this part:internalNote: Ask legal before we publish this/);
  assert.match(text, /review › by: Sam Examplereview › done: false/);
  assert.deepEqual(checkPage(pageOf(noted)).hidden.map(({ message }) => message),
    ['Readers won’t see “internalNote” in “Welcome”.', 'Readers won’t see “review” in “Welcome”.']);
  const odd = { type: 'x-forecast', headline: 'Rain', items: [{ label: 'High', value: 12 }] };
  assert.match(editorOf(pageOf(odd)),
    /Readers don’t see this block:headline: Rainitems 1 › label: Highitems 1 › value: 12/);
  assert.deepEqual(checkPage(pageOf(odd)).hidden.map(({ message }) => message),
    ['Readers won’t see this block: it is “x-forecast”, a type this editor doesn’t know.']);
  const part = pageOf({ type: 'section', title: 'Part', blocks: [known, odd] });
  assert.deepEqual(checkPage(part).hidden.map(({ message }) => message),
    ['Readers won’t see blocks 2 in “Part”: it is “x-forecast”, a type this editor doesn’t know.']);
  assert.deepEqual(checkPage(pageOf({ type: 'paragraph', text: 'Welcome' })).hidden, []);
});
