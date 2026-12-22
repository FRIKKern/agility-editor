// A block filled from a document field shows the field's value, never what was stored under it, also when it was
// stored the PortableDoc way (`{ type: 'text', value }`), which Email reads only after it is respelled. Every reader
// surface, and the two routes that take a page as stored: the mail transform and the surface export (built, not
// connected in the editor). Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';
import { emailOf, pageOf, SURFACES, terminalOf } from '../test-support/old-types.mjs';

const inline = (/** @type {string} */ value) => [{ type: 'text', value }];
const OLD = inline('Old words');
const STORED = {
  paragraph: { type: 'paragraph', content: OLD }, quote: { type: 'quote', content: OLD, attribution: 'Sam Example' },
  heading: { type: 'heading', level: 2, content: OLD }, callout: { type: 'callout', title: 'Kept', content: OLD },
  cards: { type: 'cards', items: [{ title: 'Old words', text: OLD }] },
};
const doc = (/** @type {object} */ node) =>
  ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', ...node }] }] });
/** Each value, its field type and what is shown. @type {Record<string, [any, string, string]>} */
const VALUES = {
  'a live value': ['Live words', 'string', 'Live words'], 'only a fallback': [undefined, 'string', 'Fallback'],
  'a rich value': [doc({ text: 'Live words' }), 'portableDoc', 'Live words'],
  'a rich value as PortableDoc': [doc({ value: 'Live words' }), 'portableDoc', 'Live words'],
};
const strip = (/** @type {string} */ html) => html.replace(/<style[^]*?<\/style>|<[^>]*>/g, ' ');

/** The words of the block on each route. @param {any} page @param {string} type
 * @returns {Record<string, () => string>} */
function routes(page, type) {
  const [section] = page.sections, schema = { type: 'page', fields: [{ name: 'lead', title: 'A field', type }] };
  const context = /** @type {any} */ ({ doc: page.values, schema,
    emailTheme: { ink: [20, 20, 20], paper: [255, 255, 255] } });
  const exported = () => {
    const out = buildSurfaceExport(section, context);
    assert.ok(out.ok, JSON.stringify([out.web.findings, out.email.findings, out.tui.findings]));
    return out;
  };
  return { ...Object.fromEntries(Object.entries(SURFACES).map(([name, draw]) => [name, () => draw(page)])),
    'the mail transform': () => strip(renderMailHtml(transformWebToMail(section, context).chunks
      .flatMap(({ nodes }) => nodes))),
    'the export, email': () => strip(exported().email.html), 'the export, terminal': () => exported().tui.frame };
}

for (const [what, [value, fieldType, shown]] of Object.entries(VALUES)) {
  for (const [name, stored] of Object.entries(STORED)) {
    test(`a bound ${name} with ${what} shows it once, and nothing old`, () => {
      const block = { ...stored, binding: { field: 'lead', fallback: 'Fallback' } };
      const page = pageOf(block, value === undefined ? {} : { lead: value });
      const wrong = Object.entries(routes(page, fieldType)).flatMap(([route, draw]) => {
        let text;
        try { text = draw(); } catch (error) { text = `threw ${error.message}`; }
        return text.split(shown).length === 2 && !/Old|threw/.test(text) ? [] : [`${route}: ${text.slice(0, 160)}`];
      });
      assert.deepEqual(wrong, []);
      // A heading takes plain words only, by its contract, so no field marks the rich value it was given.
      if (name === 'heading' && what.startsWith('a rich')) return;
      assert.match(emailOf(page), /data-field-ref="lead"/, 'the email marks the field');
      assert.match(terminalOf(page), /\[field:/, 'Terminal names the field');
    });
  }
}

/** Types of this editor that hold other words than their field's. A Hero keeps its heading beside the value, also
 * when it stands on the page itself, as before. */
const HOLDERS = {
  ...STORED, card: { type: 'card', title: 'Old words' }, list: { type: 'list', items: ['Old words'] },
  table: { type: 'table', rows: [['Old words']] }, tabs: { type: 'tabs', tabs: [{ label: 'Old words', blocks: [] }] },
  steps: { type: 'steps', steps: [{ title: 'Old words' }] },
  expandable: { type: 'expandable', summary: 'Old words', blocks: [] },
  columns: { type: 'columns', columns: [[{ type: 'paragraph', text: 'Old words' }]] },
  'heading with a heading': { type: 'heading', level: 2, heading: 'Old words', text: 'Old words' },
};
for (const [what, [value, , shown]] of Object.entries(VALUES)) {
  if (value === undefined) continue;
  test(`a block in a section shows ${what} once, and nothing old`, () => {
    const wrong = Object.entries(HOLDERS).flatMap(([name, stored]) => {
      const block = { ...stored, id: 'in', binding: { field: 'lead', fallback: 'Fallback' } };
      const page = pageOf({ type: 'section', blocks: [block] }, { lead: value });
      return Object.entries(SURFACES).flatMap(([surface, draw]) => {
        let text;
        try { text = draw(page); } catch (error) { text = `threw ${error.message}`; }
        return text.split(shown).length === 2 && !/Old|Fallback|threw/.test(text) ? []
          : [`${name}, ${surface}: ${text.slice(0, 120)}`];
      });
    });
    assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} fail`);
  });
}

test('a value of 0 or no is a value', () => {
  for (const value of [0, false]) {
    const node = { id: 'old', type: 'ingress', content: { text: 'Old words', binding: { field: 'lead' } },
      boundFields: [{ field: { name: 'lead', title: 'A field' }, placeholder: false, value }] };
    const html = renderMailHtml(/** @type {any} */ ([node]));
    assert.doesNotMatch(html, /Old words/);
    assert.match(html, new RegExp(`>${value}<`));
  }
});

test('a block mail has no row for shows no stored words while its field has no value', () => {
  const node = { id: 'old', type: 'ingress', content: { text: 'Old words', binding: { field: 'lead' } },
    boundFields: [{ field: { name: 'lead', title: 'A field' }, placeholder: true }] };
  const html = renderMailHtml(/** @type {any} */ ([node]));
  assert.doesNotMatch(html, /Old words/);
  assert.match(html, /A field: no value yet/);
});
