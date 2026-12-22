// A block Web doesn't draw, inside one it does, is only its words: nothing that reads the outer block, a table's cell
// or the label a screen reader says, meets a field that isn't content. The HTML is read with its attributes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { OLDER_TYPES } from '../src/model/content-fields.js';
import { EXAMPLES, missing, pageOf } from '../test-support/old-types.mjs';

const NOTE = 'Ask legal before we publish this', run = [{ type: 'text', value: NOTE }];
/** The places an older block can stand, the outer block without a name of its own. @type {Record<string, any>} */
const PLACES = { 'on the page': (block) => block, 'in a section': (block) => ({ type: 'section', blocks: [block] }),
  'two sections in': (block) => ({ type: 'section', blocks: [{ type: 'section', blocks: [block] }] }),
  'in a column': (block) => ({ type: 'columns', columns: [[block]] }),
  'in a column of records': (block) => ({ type: 'columns', columns: [{ blocks: [block] }] }),
  'in a card': (block) => ({ type: 'card', slots: { body: [block] } }),
  'as a card’s title': (block) => ({ type: 'card', slots: { title: [block] } }),
  'as a card’s picture and action': (block) =>
    ({ type: 'card', slots: { title: 'Kept', media: block, action: block } }),
  'in cards': (block) => ({ type: 'cards', items: [{ title: 'Kept', text: [block] }] }),
  'in a cell': (block) => ({ type: 'table', rows: [[block]] }), 'as a head': (block) => ({ type: 'table', head: [block],
    rows: [['Kept']] }),
  'in a step': (block) => ({ type: 'steps', steps: [{ blocks: [block] }] }),
  'in a tab': (block) => ({ type: 'tabs', tabs: [{ blocks: [block] }] }),
  'in a fold': (block) => ({ type: 'expandable', blocks: [block] }),
  'as a fold’s summary': (block) =>
    ({ type: 'expandable', summary: [block], blocks: [{ type: 'paragraph', text: 'Kept' }] }),
  'in a callout': (block) => ({ type: 'callout', text: 'Kept', slots: { body: [block] } }),
  'as a figure’s child': (block) => ({ type: 'figure', child: block }),
  'in a gallery': (block) => ({ type: 'gallery', caption: [block], items: [{ src: 'https://example.com/a.png' }] }),
  'in a list item': (block) => ({ type: 'list', items: [{ text: 'Kept', children: [block] }] }),
  'in a rich value': (block) => ({ type: 'paragraph', text: { blocks: [block] } }) };
const html = (/** @type {any} */ block) => {
  const page = pageOf(block);
  return [renderPageShape(page).html, renderLive({ ...page, section: page.sections[0] }, 'wide', [])];
};

for (const [place, hold] of Object.entries(PLACES)) {
  test(`${place}, a field that is no content reaches no text and no label`, () => {
    const failed = [];
    for (const type of OLDER_TYPES) {
      const { block } = EXAMPLES[type] ?? { block: { type } };
      // Runs as the text of a type whose definition has no text.
      const text = EXAMPLES[type] && !('text' in block) && !('content' in block) && { text: run };
      const left = { inline: NOTE, runs: run, note: NOTE, internalNote: NOTE, ...text };
      for (const drawn of html(hold({ ...left, ...block }))) {
        const at = drawn.indexOf('legal');
        if (at >= 0) failed.push(`${type}: ${drawn.slice(Math.max(0, at - 90), at + 30)}`);
      }
    }
    assert.deepEqual(failed, []);
  });

  test(`${place}, a film says it can’t be shown, and nothing it is called`, () => {
    for (const name of ['heading', 'text', 'content', 'inline', 'runs', 'children', 'label', 'title', 'name', 'caption',
      'alt']) {
      for (const value of [NOTE, run]) {
        for (const drawn of html(hold({ type: 'video', src: 'https://example.com/a.mp4', [name]: value }))) {
          assert.doesNotMatch(drawn, /legal/, name);
        }
      }
    }
  });
}

test('the words of an older block in a cell, a column and a card are all there', () => {
  const holders = ['section', 'terminal'], { DOMParser } = new JSDOM('').window;
  for (const type of OLDER_TYPES.filter((each) => EXAMPLES[each]?.words.length && !holders.includes(each))) {
    const { block, words } = EXAMPLES[type];
    for (const place of ['in a section', 'in a column', 'in a card', 'in a cell', 'in a step']) {
      const page = new DOMParser().parseFromString(html(PLACES[place](block))[0], 'text/html');
      assert.deepEqual(missing(page.querySelector('[data-block=old]').textContent, words), [], `${type} ${place}`);
    }
  }
});
