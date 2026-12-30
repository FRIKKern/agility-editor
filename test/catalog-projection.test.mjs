// Mount a valid section and parse /live independently. Compare with literal reading order, names,
// links and pre-catalog HTML. The cases cover binding fallbacks and omissions, not live data fetch,
// arbitrary field types, browser paint or assistive speech.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { blockHtml } from '../src/canvas/page-render.js';
import { validateSection } from '../src/model/place.js';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';

const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
for (const key of ['HTMLElement', 'customElements', 'document', 'window', 'CustomEvent', 'Node', 'Element', 'Event']) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, key);
  globalThis[key] = window[key];
  after(() => saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]);
}
await import('../src/element/bp-agility.js');
after(() => window.close());

function surfaces(t, data, page = {}) {
  const block = { id: 'example', ...data };
  const section = { id: 'story', type: 'section', blocks: [block], layout: { mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true } }, relations: [] } };
  assert.deepEqual(validateSection(section), []);
  const host = document.createElement('bp-agility');
  document.body.append(host);
  Object.assign(host, page, { section });
  const html = renderLive({ section, ...page }, 'wide');
  const live = new JSDOM(html).window;
  t.after(() => { host.remove(); live.close(); });
  const tile = host.querySelector('[data-block-id=example]');
  const note = document.getElementById(tile.getAttribute('aria-describedby'))?.textContent;
  const roots = [tile.firstElementChild, live.document.querySelector('[data-block=example]')];
  return { roots, note, html, block };
}

const picture = { src: '/coast.png', alt: 'Coast at dawn', caption: 'First tide' };
const text = value => ({ type: 'text', value });
const paragraph = words => ({ type: 'paragraph', text: words });
const card = slots => ({ type: 'card', slots });

for (const [block, selector, expected] of [
  [card({ body: 'Directions' }), 'article p', 'Directions'],
  [{ type: 'columns', columns: [[paragraph('Left')]] }, 'div p', 'Left'],
  [{ type: 'media', ...picture }, 'figure figcaption', 'First tide'],
  [{ type: 'table', rows: [['Row']] }, 'tbody td', 'Row'],
]) {
  test(block.type + ' keeps its structured fields next to rich content', t => {
    const { roots } = surfaces(t, { ...block, content: [text('Rich words')] });
    for (const root of roots) assert.equal(root?.querySelector(selector)?.textContent, expected);
  });
}

test('a bound action uses the reader destination and an omitted action has no link', t => {
  const action = { type: 'action', href: '/old', label: 'Go',
    binding: { field: 'url', mode: 'link', fallback: '/new' } };
  const missing = { ...action, label: 'Private', binding: { field: 'absent', mode: 'link' } };
  const { roots } = surfaces(t, card({ action: [action, missing] }));
  for (const root of roots) {
    assert.deepEqual([...root.querySelectorAll('a')].map(a => a.getAttribute('href')), ['/new']);
    assert.doesNotMatch(root.outerHTML, /Private|\/old/);
  }
});

test('a field shows the same words in a card and a tab on the canvas as to readers', t => {
  const page = { fields: [{ name: 'hours', title: 'Hours', type: 'string' }], values: { hours: 'Open' } };
  for (const type of ['paragraph', 'list']) {
    const child = { type, items: ['Stored'], binding: { field: 'hours', fallback: 'Closed' } };
    for (const data of [card({ body: [child] }), { type: 'tabs', tabs: [{ label: 'Day', blocks: [child] }] }]) {
      const { roots } = surfaces(t, data, page);
      for (const root of roots) assert.equal(root.querySelector('p').textContent, 'Open');
    }
  }
});

test('the action slot supplies the link binding mode when the item omits type and mode', t => {
  const action = { href: '/old', label: 'Visit', binding: { field: 'url', fallback: '/new' } };
  const { roots } = surfaces(t, card({ action }));
  for (const root of roots) {
    const links = [...root.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);
    assert.deepEqual(links, [['Visit', '/new']]);
  }
});

test('a bound heading supplies the reader title and description', t => {
  const title = { type: 'heading', heading: 'Stale', binding: { field: 'title', mode: 'text', fallback: 'Plan' } };
  const { roots, note } = surfaces(t, card({ title: [title] }));
  for (const root of roots) {
    assert.equal(root.querySelector('strong').textContent, 'Plan');
    assert.equal(root.getAttribute('aria-label'), 'Plan');
    assert.doesNotMatch(root.outerHTML, /Stale/);
  }
  assert.equal(note, '1 of 1. Plan');
});

test('omitted card paragraphs supply no visible or accessible words', t => {
  const body = [paragraph('Public'), { ...paragraph('Omitted'), binding: { field: 'hidden', mode: 'text' } }];
  const { roots, note } = surfaces(t, card({ body }));
  for (const root of roots) {
    assert.equal(root.textContent, 'Public');
    assert.equal(root.getAttribute('aria-label'), 'Public');
    assert.doesNotMatch(root.outerHTML, /Omitted/);
  }
  assert.equal(note, '1 of 1. Public');
});

for (const key of ['content', 'child']) {
  test('media reads the alt and caption from ' + key, t => {
    const { roots, note } = surfaces(t, { type: 'media', [key]: picture });
    for (const root of roots) {
      assert.equal(root.querySelector('img').getAttribute('src'), '/coast.png');
      assert.equal(root.querySelector('img').alt, 'Coast at dawn');
      assert.equal(root.querySelector('figcaption')?.textContent, 'First tide');
    }
    assert.equal(note, '1 of 1. Coast at dawn');
  });
}

test('mixed card bodies keep each text, picture and paragraph in place', t => {
  const body = [text('First'), { type: 'image', ...picture }, paragraph('Last')];
  const { roots } = surfaces(t, card({ body }));
  for (const root of roots) {
    assert.deepEqual([...root.children].map(el => [el.localName, el.textContent]),
      [['p', 'First'], ['figure', 'First tide'], ['p', 'Last']]);
    assert.equal(root.querySelector('img').alt, 'Coast at dawn');
  }
});

const bound = [
  { ...paragraph('Omitted'), binding: { field: 'private', mode: 'text' } },
  { ...paragraph('Stale'), binding: { field: 'public', mode: 'text', fallback: 'Fresh' } },
];
const expandable = { type: 'expandable', summary: 'Show info', open: true, blocks: bound };

for (const [example, data, expected] of [
  ['wrapped card body', card({ body: { blocks: bound } }), 'Fresh'],
  ['column with expandable', { type: 'columns', columns: [{ blocks: [expandable] }] }, 'Show infoFresh'],
  ['wrapped card body with expandable', card({ body: { blocks: [expandable] } }), 'Show infoFresh'],
]) {
  test(example + ' exposes only projected descendants', t => {
    const before = structuredClone(data);
    const { roots, note } = surfaces(t, data);
    for (const root of roots) {
      assert.equal(root.textContent, expected);
      assert.deepEqual([...root.querySelectorAll('p')].map(p => p.textContent), ['Fresh']);
      assert.doesNotMatch(root.outerHTML, /Omitted|Stale/);
      assert.equal(root.getAttribute('aria-label'), 'Fresh');
      if (expected !== 'Fresh') assert.equal(root.querySelector('details[open] summary')?.textContent, 'Show info');
    }
    assert.equal(note, '1 of 1. Fresh');
    assert.deepEqual(data, before);
  });
}

test('table cells use the same projection without shifting columns on omission', t => {
  const { roots, note } = surfaces(t, { type: 'table', rows: [[...bound, { blocks: bound }]] });
  for (const root of roots) {
    assert.deepEqual([...root.querySelectorAll('td')].map(cell => cell.textContent), ['', 'Fresh', 'Fresh']);
    assert.equal(root.getAttribute('aria-label'), 'Fresh');
    assert.doesNotMatch(root.outerHTML, /Omitted|Stale/);
  }
  assert.equal(note, '1 of 1. Fresh');
});

const fallback = (mode, value) => ({ field: 'public', mode, fallback: value });
const nestedParagraph = stored => ({ type: 'paragraph', content: [
  { ...text(''), binding: { field: 'private', mode: 'text' } },
  { ...text(stored), binding: fallback('text', 'Fresh') },
] });

for (const stored of ['Stale', '']) {
  test('the expandable keeps its projected paragraph with stored ' + JSON.stringify(stored), t => {
    const detail = { ...expandable, blocks: [nestedParagraph(stored)] };
    const data = card({ body: { blocks: [detail] } });
    const before = structuredClone(data);
    const { roots, note } = surfaces(t, data);
    for (const root of roots) {
      assert.equal(root.textContent, 'Show infoFresh');
      assert.equal(root.querySelector('details[open] p')?.textContent, 'Fresh');
      assert.equal(root.getAttribute('aria-label'), 'Fresh');
    }
    assert.equal(note, '1 of 1. Fresh');
    assert.deepEqual(data, before);
  });
}

for (const [slot, item, selector, attribute, expected] of [
  ['title', { type: 'heading', heading: '', binding: fallback('text', 'Plan') }, 'strong', '', 'Plan'],
  ['body', nestedParagraph(''), 'p', '', 'Fresh'],
  ['media', { type: 'image', src: '', alt: 'Bay', binding: fallback('media', '/bay.png') }, 'img', 'src', '/bay.png'],
  ['action', { type: 'action', href: '', label: 'Go', binding: fallback('link', '/go') }, 'a', 'href', '/go'],
]) {
  test('the ' + slot + ' slot keeps its fallback when stored empty', t => {
    const { roots, note } = surfaces(t, card({ [slot]: [item] }));
    const name = { media: 'Bay', action: 'Go' }[slot] ?? expected;
    for (const root of roots) {
      const el = root?.querySelector(selector);
      assert.equal(attribute ? el?.getAttribute(attribute) : el?.textContent, expected);
      assert.equal(root.getAttribute('aria-label'), name);
    }
    assert.equal(note, '1 of 1. ' + name);
  });
}

// Each enclosing field below would be empty if the paragraph were discarded before its child resolved.
const wrapped = { blocks: [nestedParagraph('')] };
for (const [field, data, selector] of [
  ['title', card({ title: wrapped }), 'strong'],
  ['media caption', card({ media: { ...picture, caption: wrapped } }), 'figcaption'],
  ['action label', card({ action: { label: wrapped, href: '/visit' } }), 'a'],
  ['column', { type: 'columns', columns: [wrapped] }, 'p'],
  ['table cell', { type: 'table', rows: [[wrapped]] }, 'td'],
]) {
  test(field + ' keeps words supplied only by a descendant fallback', t => {
    const { roots } = surfaces(t, data);
    for (const root of roots) assert.equal(root?.querySelector(selector)?.textContent, 'Fresh');
  });
}

test('only missing descendants leave no paragraph or stale description', t => {
  const empty = { type: 'paragraph', content: [{ ...text('Private'), binding: { field: 'absent', mode: 'text' } }] };
  const { roots, note } = surfaces(t, card({ body: { blocks: [empty, paragraph('Next')] } }));
  for (const root of roots) {
    assert.deepEqual([...root.querySelectorAll('p')].map(el => el.textContent), ['Next']);
    assert.equal(root.getAttribute('aria-label'), 'Next');
  }
  assert.equal(note, '1 of 1. Next');
});

// Literal bytes from the original prose path at b6e2a195, including its attribute order and escaping.
for (const [data, label] of [
  [{ type: 'card', title: 'Title only' }, 'Title only'],
  [{ type: 'card', title: 'Top level', body: 'Other', media: picture }, 'Top level'],
  [{ type: 'table', title: 'Schedule', rows: [['Noon']] }, 'Schedule'],
  [{ type: 'card', label: 'Visit us', body: 'Directions' }, 'Visit us'],
  [{ type: 'columns', name: 'A & B', columns: [[paragraph('Left')]] }, 'A &amp; B'],
  [{ type: 'media', ...picture, label: 'Original' }, 'Original'],
]) {
  test('keeps published bytes for ' + label, t => {
    const { block, html, roots } = surfaces(t, data);
    const expected = '<p data-block="example" dir="auto">' + label + '</p>';
    assert.equal(blockHtml(block, undefined, new Set()), expected);
    assert.ok(html.includes(expected));
    assert.equal(roots[0].outerHTML, expected.replace(' data-block="example"', ''));
  });
}
