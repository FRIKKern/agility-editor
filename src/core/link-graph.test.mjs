import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { extractLinkGraph, lowerLinkFootnotes, validateLinkGraph } from './link-graph.js';

/** @type {import('../model/binding.js').DocSchema} */
const schema = {
  type: 'page',
  fields: [
    { name: 'hero.destination', type: 'url', title: 'Destination' },
    { name: 'body', type: 'portableDoc', title: 'Body' },
    { name: 'related', type: 'url', title: 'Related' },
    { name: 'caption', type: 'string', title: 'Caption' },
  ],
};

test('the canonical M1 action resolves to its section ID', () => {
  const graph = extractLinkGraph(createM1Page());
  assert.deepEqual(validateLinkGraph(graph), []);
  assert.deepEqual(lowerLinkFootnotes(graph).mail, [{
    number: 1, href: '#s1', paths: ['blocks[3].href'], target: { slug: 's1', path: 'id', owner: '' },
  }]);
});

test('nested blocks, rich text marks, citations and fields share one graph in reading order', () => {
  const section = {
    type: 'section', id: 'intro',
    blocks: [
      { type: 'action', id: 'jump', href: '#old-target', binding: { field: 'hero.destination' } },
      { type: 'paragraph', id: 'copy', content: [
        { type: 'text', value: 'Intro', marks: [{ type: 'link', attrs: { href: '#intro' } }] },
        { type: 'link', href: '/guide#topic', children: ['Guide'] },
        { type: 'blockref', target: 'another-page', anchor: 'remote-target' },
      ] },
      { type: 'cards', id: 'cards', items: [{ slots: {
        body: { type: 'quote', cite: '/guide#topic', content: ['A quote'] },
        action: { type: 'button', href: '#thème' },
      } }] },
      { type: 'image', id: 'illustration', src: 'data:image/png;base64,AAAA' },
      { type: 'paragraph', id: 'body', binding: { field: 'body', mode: 'rich' } },
    ],
  };
  const doc = {
    caption: 'javascript:plain-text',
    related: '#intro',
    body: { blocks: [
      { type: 'heading', id: 'heading', anchor: { slug: 'thème' } },
      { type: 'paragraph', content: [{ type: 'link', href: '/relative' }] },
    ] },
    hero: { destination: '#th%C3%A8me' },
  };
  const before = structuredClone({ section, doc });
  const graph = extractLinkGraph(section, { doc, schema });
  assert.deepEqual(validateLinkGraph(graph), []);
  assert.deepEqual(graph.anchors.map(({ slug }) => slug), [
    'intro', 'jump', 'copy', 'cards', 'illustration', 'body', 'thème', 'heading',
  ]);
  const expected = [
    { number: 1, href: '#th%C3%A8me', paths: ['blocks[0].href', 'blocks[2].items[0].slots.action.href'],
      target: { slug: 'thème', path: 'blocks[4].content.blocks[0].anchor.slug',
        owner: 'blocks[4].content.blocks[0]' } },
    { number: 2, href: '#intro', paths: ['blocks[1].content[0].marks[0].attrs.href', 'doc.related'],
      target: { slug: 'intro', path: 'id', owner: '' } },
    { number: 3, href: '/guide#topic', paths: ['blocks[1].content[1].href', 'blocks[2].items[0].slots.body.cite'] },
    { number: 4, href: '/relative', paths: ['blocks[4].content.blocks[1].content[0].href'] },
  ];
  const { mail, tui } = lowerLinkFootnotes(graph);
  assert.deepEqual(mail, expected);
  assert.deepEqual(tui, expected);
  mail[0].paths.pop();
  mail[0].target.slug = 'changed';
  assert.deepEqual(tui, expected);
  assert.deepEqual(lowerLinkFootnotes(graph).mail, expected);
  assert.deepEqual({ section, doc }, before);
});

test('planted broken fragments, duplicate slugs and self-references have stable paths and severity', () => {
  const tree = { sections: [
    { id: 'overview', blocks: [
      { type: 'heading', id: 'topic', anchor: 'topic' },
      { type: 'action', href: '#toipc' },
      { type: 'action', href: '#Topic' },
      { type: 'action', href: '#%' },
      { type: 'action', href: '#' },
      { type: 'action', href: '#topic' },
      { type: 'heading', id: 'local', content: [{ type: 'link', href: '#local' }] },
      { type: 'action', href: '#overview' },
    ] },
    { id: 'details', blocks: [{ type: 'anchor', slug: 'topic' }] },
  ] };
  const graph = extractLinkGraph(tree);
  assert.deepEqual(validateLinkGraph(graph).map(({ code, path, severity }) => [code, path, severity]), [
    ['duplicate-anchor', 'sections[1].blocks[0].slug', 'error'],
    ['broken-anchor', 'sections[0].blocks[1].href', 'error'],
    ['broken-anchor', 'sections[0].blocks[2].href', 'error'],
    ['broken-anchor', 'sections[0].blocks[3].href', 'error'],
    ['broken-anchor', 'sections[0].blocks[4].href', 'error'],
    ['ambiguous-anchor', 'sections[0].blocks[5].href', 'error'],
    ['self-reference', 'sections[0].blocks[6].content[0].href', 'warning'],
  ]);
  assert.deepEqual(lowerLinkFootnotes(graph).tui.map(({ number, href }) => [number, href]), [
    [1, '#local'], [2, '#overview'],
  ]);
});

test('planted unsafe destinations in blocks, fallbacks and Document Fields never reach a footnote', () => {
  const plants = [
    ' JaVaScRiPt:example', 'java\tscript:example', 'data:text/html,example', 'vbscript:example',
    'file:/example', 'blob:example', 'custom:example', '//example', '/\\example', '/path\x1bexample',
    'https://', 'mailto:', '',
  ];
  const section = { blocks: [
    ...plants.map((href) => ({ type: 'action', href })),
    { type: 'button', href: '/old', binding: { field: 'hero.destination', fallback: 'data:text/html,example' } },
    { type: 'action', href: '/safe' },
  ] };
  const doc = {
    related: 'javascript:example',
    body: { blocks: [{ type: 'paragraph', content: [{ type: 'link', href: 'data:text/html,example' }] }] },
  };
  const graph = extractLinkGraph(section, { doc, schema });
  assert.deepEqual(validateLinkGraph(graph).map(({ code, path }) => [code, path]), [
    ...Array.from({ length: plants.length + 1 }, (_, i) => ['unsafe-url', `blocks[${i}].href`]),
    ['unsafe-url', 'doc.body.blocks[0].content[0].href'],
    ['unsafe-url', 'doc.related'],
  ]);
  for (const table of Object.values(lowerLinkFootnotes(graph))) {
    assert.deepEqual(table, [{ number: 1, href: '/safe', paths: [`blocks[${plants.length + 1}].href`] }]);
  }
});

test('ordinary permitted destinations and exact-case, percent-encoded anchor lookup', () => {
  const hrefs = ['https://example.invalid/path', 'HTTP://example.invalid', 'mailto:help', 'tel:+1234',
    './next', '?view=detail', 'guide#start', '#Topic', '#%54opic', '#topic'];
  const graph = extractLinkGraph([
    { type: 'heading', id: 'Topic' },
    { type: 'anchor', slug: 'topic' },
    ...hrefs.map((href) => ({ type: 'link', href })),
  ]);
  assert.deepEqual(validateLinkGraph(graph), []);
  assert.deepEqual(lowerLinkFootnotes(graph).mail.map(({ href }) => href), hrefs.filter((href) => href !== '#%54opic'));
  assert.deepEqual(lowerLinkFootnotes(graph).tui.at(-2).paths, ['[9].href', '[10].href']);
});

test('shared fields preserve each use and object key insertion order leaves the tables stable', () => {
  const first = { type: 'button', binding: { field: 'hero.destination' } };
  const second = { type: 'button', href: '/separate' };
  const a = { slots: { first, second } };
  const b = { slots: { second, first } };
  const context = { doc: { hero: { destination: '/shared' } }, schema };
  const graph = extractLinkGraph([a, b], context);
  assert.deepEqual(graph, extractLinkGraph([b, a], context));
  assert.deepEqual(lowerLinkFootnotes(graph).mail[0].paths, ['[0].slots.first.href', '[1].slots.first.href']);
});

test('data traversal ignores inherited and accessor values and terminates on cyclic content', () => {
  const block = Object.assign(Object.create({ id: 'inherited', href: '/inherited' }), {
    type: 'button', binding: { field: 'hero.destination' },
  });
  const hero = { get destination() { throw new Error('field getter'); } };
  Object.defineProperty(block, 'href', { get() { throw new Error('block getter'); } });
  block.children = [block];
  const graph = extractLinkGraph([block], { doc: { hero }, schema });
  assert.deepEqual(graph, { anchors: [], links: [] });
});

test('a planted live URL is reported at each bound use and field anchors collide with block anchors', () => {
  const action = { type: 'action', href: '/local', binding: { field: 'hero.destination', fallback: '/fallback' } };
  const section = { blocks: [{ type: 'heading', id: 'shared-target' }, action, action] };
  const doc = {
    hero: { destination: 'javascript:example' },
    body: { blocks: [{ type: 'anchor', slug: 'shared-target' }] },
  };
  const graph = extractLinkGraph(section, { doc, schema });
  assert.deepEqual(validateLinkGraph(graph).map(({ code, path }) => [code, path]), [
    ['duplicate-anchor', 'doc.body.blocks[0].slug'],
    ['unsafe-url', 'blocks[1].href'],
    ['unsafe-url', 'blocks[2].href'],
  ]);
  assert.deepEqual(lowerLinkFootnotes(graph), { mail: [], tui: [] });
});
