import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '@agility/editor/render';
import { JSDOM } from 'jsdom';

const fields = [{ name: 'hours', title: 'Hours', type: 'string' }, { name: 'url', title: 'URL', type: 'url' },
  { name: 'shop.info', title: 'Info', type: 'portableDoc' }];
const layout = { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 24, ref: true } }, relations: [] };

function draw(block, values) {
  const section = { id: 'section', type: 'section', blocks: [block], layout };
  const page = { id: 'home', rev: '1', updatedAt: null, draft: false, sections: [section],
    fields, readingOrder: [block.id] };
  if (values) page.values = values;
  const before = structuredClone(page);
  const result = renderPageShape(page);
  deepEqual(page, before);
  equal(result.status, 200, JSON.stringify(result.findings));
  return JSDOM.fragment(result.html);
}

function read(block, values) {
  const page = draw(block, values);
  return [...page.querySelectorAll('[data-block=item], [data-agility-child=item]')].map(node => {
    equal(node.childElementCount, 0);
    return [node.textContent, node.getAttribute('href')];
  });
}

const tab = child => ({ id: 'tabs', type: 'tabs', tabs: [{ label: 'Hours', blocks: [child] }] });
const card = child => ({ id: 'card', type: 'card', slots: { body: [child] } });
const column = child => ({ id: 'cols', type: 'columns', columns: [{ blocks: [child] }] });
const holders = {
  tab, card, column, 'tab in card': b => card(tab(b)), 'card in column': b => column(card(b)),
  'column in tab': b => tab(column(b)),
  steps: b => ({ id: 'steps', type: 'steps', steps: [{ children: [b] }] }),
  expandable: b => ({ id: 'more', type: 'expandable', summary: 'More', blocks: [b] }),
};

const hours = { id: 'item', type: 'paragraph', binding: { field: 'hours', fallback: 'Closed' } };

test('a paragraph shows the words of its field wherever it lies', () => {
  for (const [where, wrap] of Object.entries(holders)) {
    deepEqual(read(wrap(hours), { hours: 'Open <em>today</em>' }), [['Open <em>today</em>', null]], where);
  }
});

test('an empty field shows nothing in a tab, and one without a fallback shows its words', () => {
  deepEqual(read(tab(hours), { hours: '' }), []);
  deepEqual(read(tab({ ...hours, binding: { field: 'hours' } }), { hours: 'Open' }), [['Open', null]]);
});

test('a nested button checks a field address just like a written address', () => {
  const href = 'javascript:alert(1)';
  const button = { id: 'item', type: 'button', text: 'Visit' };
  const written = read({ ...button, href });
  deepEqual(written, [['Visit', '#']]);
  const bound = { ...button, binding: { field: 'url', fallback: '/closed' } };
  deepEqual(read(bound, { url: href }), written);
  deepEqual(read(tab(card(bound)), { url: href }), written);
});

test('a card names itself and links its action from the current page alone', () => {
  const slots = { title: { binding: { field: 'hours', fallback: 'Closed' } },
    action: { label: 'Visit', binding: { field: 'url', fallback: '/closed' } } };
  const item = tab({ type: 'card', slots });
  for (const values of [{ hours: 'Open', url: '/open' }, { hours: 'Later', url: '/later' }, undefined]) {
    const article = draw(item, values).querySelector('article');
    equal(article.getAttribute('aria-label'), values?.hours ?? 'Closed');
    equal(article.querySelector('strong').textContent, values?.hours ?? 'Closed');
    equal(article.querySelector('a').getAttribute('href'), values?.url ?? '/closed');
  }
});

test('rich words at a field path survive two tabs', () => {
  const item = { id: 'item', type: 'paragraph', binding: { field: 'shop.info', mode: 'rich' } };
  const values = { shop: { info: [{ type: 'text', text: 'Fresh' }] } };
  const direct = read(item, values);
  deepEqual(direct, [['Fresh', null]]);
  deepEqual(read(tab(tab(item)), values), direct);
});

test('a bound list shows its field, never its stored items', () => {
  const list = { id: 'item', type: 'list', items: ['Stored'], binding: { field: 'hours', mode: 'text' } };
  for (const [where, wrap] of Object.entries(holders)) {
    deepEqual(read(wrap(list), { hours: 'Open' }), [['Open', null]], where);
  }
});

test('a list with no field to follow, or inside a list item, keeps its stored items', () => {
  const stored = binding => ({ id: 'item', type: 'list', items: ['Stored'], binding });
  const inner = { ...stored({ field: 'hours', fallback: 'Closed' }), id: 'inner' };
  for (const wrap of [card, column]) {
    const lists = [stored({}), stored('hours'), stored({ fallback: 'Closed' }),
      { id: 'item', type: 'list', items: [{ text: 'Outer', children: [inner] }] }];
    for (const list of lists) for (const hours of ['Open', '']) {
      equal([...draw(wrap(list), { hours }).querySelectorAll('li')].pop()?.textContent, 'Stored');
    }
  }
});

test('a link with a field gives a card its own words, never the address', () => {
  for (const words of [{ label: 'Visit' }, { title: 'Visit' }]) {
    const link = { id: 'item', type: 'link', ...words, binding: { field: 'url', fallback: '/closed' } };
    for (const url of ['javascript:alert(1)', '/open']) {
      for (const slot of ['title', 'body', 'action']) {
        const article = draw({ id: 'card', type: 'card', slots: { [slot]: link } }, { url }).querySelector('article');
        deepEqual([article?.textContent, article?.getAttribute('aria-label')], ['Visit', 'Visit'], slot);
      }
    }
  }
});
