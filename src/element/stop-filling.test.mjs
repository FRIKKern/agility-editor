// "Stop filling this block": what the field showed stays in the block, in the same step.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { keptValue } from '../ops/kept-value.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
await import('./bp-agility.js');

const rich = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'New ', marks: [] },
  { type: 'text', text: 'words', marks: [{ type: 'italic' }] }] }] };
const PICTURE = { src: '/new.png', alt: 'New picture' };
const doc = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const OWN = { text: 'Own words' }, OWN_PICTURE = { src: '/own.png', alt: 'Own picture' };

/** The page with one block filled from a field with `value`. */
function filled(id, set, type, value) {
  document.body.replaceChildren();
  const editor = document.createElement('bp-agility');
  document.body.append(editor);
  const section = createM1Page();
  const block = /** @type {any} */ (section.blocks.find(each => each.id === id));
  Object.assign(block, set);
  for (const slot of Object.keys(block)) if (block[slot] === undefined) delete block[slot];
  editor.section = section;
  const values = value === undefined ? {} : { story: { lead: value } };
  mountBindingPanel(editor, document.body, { fields: [{ name: 'story.lead', title: 'Lead', type }], values });
  editor.select([id]);
  return { editor, block: () => editor.section.blocks.find(each => each.id === id),
    before: structuredClone(editor.section),
    drawn: () => editor.querySelector(`[data-block-id="${id}"]`).cloneNode(true),
    stop: () => document.querySelector('ui-button[aria-label="Stop filling this block"] [data-slot=button]').click() };
}

/** The words, and what each picture and link has. */
const looks = (node) => [node.textContent, ...[...node.querySelectorAll('img, a, em')].map(each =>
  [each.localName, each.textContent, ...['src', 'alt', 'href'].map(name => each.getAttribute(name))])];
const binding = (mode) => ({ binding: { field: 'story.lead', mode } });

for (const [name, id, set, type, value, kept] of /** @type {[string, string, any, string, any, any][]} */ ([
  ['a paragraph', 'p1', { text: 'Old', ...binding('text') }, 'text', 'New words', { text: 'New words' }],
  ['a paragraph with older rich words', 'p1', { text: undefined, content: rich, ...binding('text') }, 'text', 'Plain',
    { text: 'Plain', content: undefined }],
  ['a rich paragraph', 'p1', { text: 'Old', ...binding('rich') }, 'portableDoc', rich,
    { text: undefined, content: rich }],
  ['a heading', 'h1', { heading: 'Old', ...binding('text') }, 'string', 'New title', { heading: 'New title' }],
  ['a picture', 'img', binding('media'), 'image', PICTURE, PICTURE],
  ['a link', 'a1', binding('link'), 'url', 'https://example.org/new', { href: 'https://example.org/new' }],
  ['a locked block', 'p1', { text: 'Old', locked: true, ...binding('text') }, 'text', 'New words',
    { text: 'New words' }],
  ['a field without a value', 'p1', { text: 'Old', ...binding('text') }, 'text', undefined, { text: 'Old' }],
  ['a field with only a space', 'p1', { text: 'Old', ...binding('text') }, 'text', ' ', { text: 'Old' }],
  ['a field with an empty rich value', 'p1', { ...OWN, ...binding('rich') }, 'portableDoc', { blocks: [] }, OWN],
  ['a field with one empty paragraph', 'p1', { ...OWN, ...binding('rich') }, 'portableDoc', doc(), OWN],
  ['a field with an empty paragraph and only spaces', 'p1', { ...OWN, ...binding('rich') }, 'portableDoc',
    { blocks: [...doc().blocks, ...doc({ type: 'text', text: ' \u00a0', marks: [{ type: 'italic' }] }).blocks] }, OWN],
  ['a picture field without a source', 'img', { ...OWN_PICTURE, ...binding('media') }, 'image', { src: '', alt: '' },
    OWN_PICTURE],
  ['a picture field with only a description', 'img', { ...OWN_PICTURE, ...binding('media') }, 'image',
    { alt: 'Another' }, OWN_PICTURE],
  ['a picture field with an address no edit may write', 'img', { ...OWN_PICTURE, ...binding('media') }, 'image',
    { src: 'javascript:alert(1)', alt: '' }, OWN_PICTURE],
  ['a link field with an address no edit may write', 'a1', { href: '/own', ...binding('link') }, 'url',
    'javascript:alert(1)', { href: '/own' }],
])) {
  test(`stop filling ${name}: one step, and one Undo`, () => {
    const page = filled(id, set, type, value), { editor, block, before } = page, was = page.drawn();
    // Where the field shows nothing, the block shows its own again.
    const same = !Object.entries(kept).every(([slot, own]) => set[slot] === own);
    page.stop();
    assert.equal(block().binding, undefined);
    for (const [slot, want] of Object.entries(kept)) assert.deepEqual(block()[slot], want, slot);
    if (same) assert.deepEqual(looks(page.drawn()), looks(was), 'it looks as it did');
    const after = structuredClone(editor.section);
    assert.equal(editor.undo(), true);
    assert.deepEqual(editor.section, before);
    assert.equal(editor.canUndo?.() ?? false, false, 'it was one step');
    assert.equal(editor.redo(), true);
    assert.deepEqual(editor.section, after);
  });
}

test('a link’s own words stay when the field filled where it leads', () => {
  const link = { id: 'l', type: 'link', content: 'Read more', href: '/old', ...binding('link') };
  assert.deepEqual(keptValue(/** @type {any} */ (link), { story: { lead: '/new' } }),
    { content: 'Read more', href: '/new' });
});
