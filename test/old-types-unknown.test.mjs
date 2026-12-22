// A block of a type this editor doesn't know reaches its author, in the editor and on Check page, and no reader:
// neither its words nor its type, wherever it stands and whichever way a surface is asked. Rows and questions are not
// blocks (old-types-ordinary.test.mjs). Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { proofNoteText } from '../src/chrome/surface-parity-words.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { transformWebToTui } from '../src/ops/tui-transform.js';
import { editorOf, emailOf, pageOf, SURFACES } from '../test-support/old-types.mjs';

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
  'in cards': (block) => ({ type: 'cards', items: [{ title: 'Kept words', text: [block] }] }),
  'in a callout': (block) => ({ type: 'callout', title: 'Kept words', slots: { body: [known, block] } }),
  'in a list item': (block) => ({ type: 'list', items: [{ text: 'Kept words', children: [block] }] }),
  'in a cell': (block) => ({ type: 'table', rows: [['Kept words', block]] }),
  'as a figure’s child': (block) => ({ type: 'figure', caption: 'Kept words', child: block }),
  'in a line': (block) => ({ type: 'paragraph', content: [...inline('Kept words '), block] }),
  'as a card’s picture and action': (block) => ({ type: 'card', slots: { title: 'Kept words', media: block,
    action: block } }),
  'in a link in a line': (block) => ({ type: 'paragraph', content: [...inline('Kept words '),
    { type: 'link', href: 'https://example.com/', children: [block] }] }),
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
    // A field in a list's nested block stops the email, as before: Email's check knows the fields of whole blocks.
    const cases = Object.entries(UNKNOWN).filter(([what]) => what !== 'a fallback' || !/list/.test(place));
    const failed = cases.flatMap(([what, holds]) =>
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

test('a field’s value with such a part in it keeps the part from readers', () => {
  const odd = { type: 'x-odd', text: NOTE }, link = { type: 'link', href: 'https://example.com/', children: [odd] };
  for (const value of [[link], [...inline('Kept words '), link], [known, odd], { blocks: [known, odd] }]) {
    for (const block of [{ type: 'paragraph' }, { type: 'heading', level: 2 }, { type: 'ingress' }]) {
      const page = pageOf({ ...block, binding: { field: 'lead' } }, { lead: value });
      for (const [surface, draw] of Object.entries(readers(page))) assert.doesNotMatch(draw(), /legal|x-odd/i, surface);
    }
  }
});

test('a renderer asked without the previews keeps it from readers too', () => {
  const odd = { id: 'odd', type: 'x-odd', title: NOTE, text: NOTE };
  const section = { id: 's', type: 'section', blocks: [odd] }, stat = { type: 'stat', value: 3, label: 'Kept' };
  assert.equal(renderMailPlainText({ sections: [section] }), 'This part of the page can’t be shown here.');
  assert.match(renderMailPlainText({ sections: [{ ...section, blocks: [stat] }] }), /3\nKept/);
  const mail = (/** @type {string} */ type, /** @type {object} */ content) =>
    renderMailHtml(/** @type {any} */ ([{ id: 'a', type, content }]));
  for (const html of [mail('x-odd', { title: NOTE }), mail('paragraph', { text: { blocks: [odd] } }),
    mail('cards', { items: [{ title: 'Kept', media: odd, action: odd }] })]) assert.doesNotMatch(html, /legal/);
  const surface = transformWebToTui(/** @type {any} */ (section));
  assert.equal(surface.nodes[0].title, 'This part of the page can’t be shown here.');
});

test('the editor names each field beside its words, and Check page names the block and the place', () => {
  const odd = { type: 'x-forecast', headline: 'Rain', items: [{ label: 'High', value: 12 }] };
  assert.match(editorOf(pageOf(odd)),
    /Readers don’t see this block:headline: Rainitems 1 › label: Highitems 1 › value: 12/);
  const said = (/** @type {any} */ block) => checkPage(pageOf(block)).hidden.map(({ message }) => message);
  assert.deepEqual(said(odd), ['Readers won’t see this block: it is “x-forecast”, a type this editor doesn’t know.']);
  assert.deepEqual(said({ type: 'section', title: 'Part', blocks: [known, odd] }),
    ['Readers won’t see blocks 2 in “Part”: it is “x-forecast”, a type this editor doesn’t know.']);
  assert.deepEqual(said({ type: 'paragraph', text: 'Welcome', internalNote: NOTE }), []);
});
