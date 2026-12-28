import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../canvas/page-render.js';
import { inspectSection } from '../chrome/mail-preview-view.js';
import { headingTargets } from '../model/heading-anchor.js';
import { readingOrder } from '../model/place.js';
import { open } from './rows-harness.mjs';

const initial = ['title', 'one', 'two', 'three'];

/** @returns {import('../model/types.js').Section} */
function article() {
  const places = (left, right) => Object.fromEntries(initial.map((id, i) =>
    [id, { area: /** @type {[number, number, number, number]} */ ([i + 1, left, i + 2, right]) }]));
  return {
    type: 'section', id: 'story',
    blocks: [{ id: 'title', type: 'heading', heading: 'Title', level: 1 },
      ...['One', 'Two', 'Three'].map(text => ({ id: text.toLowerCase(), type: 'paragraph', text }))],
    layout: { mode: 'place', article: true, grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true, places: places(5, 21) }, compact: { cols: 8, places: places(1, 9) } } },
  };
}

function back(page, originals) {
  const { el, before, stored } = page, copied = el.section, chosen = el.selected;
  equal(stored.length, 2, 'one accepted batch after the starting page');
  equal(el.undo(), true);
  deepEqual(el.section, before);
  deepEqual(el.selected, originals);
  equal(el.undo(), false);
  equal(el.redo(), true);
  deepEqual(el.section, copied);
  deepEqual(el.selected, chosen);
}

function linked(section) {
  const live = renderLive({ section }, 'wide');
  const { html } = inspectSection(section, undefined, section.blocks);
  match(live, /<h2 data-block="one" id="prices"/);
  for (const markup of [live, html]) {
    equal(markup.match(/ id="prices"/g)?.length, 1);
    match(markup, /href="#prices"/);
  }
}

for (const anchor of ['prices', { slug: 'prices' }]) {
  test('only the original heading owns the link target, stored as ' + typeof anchor, () => {
    const section = article();
    section.blocks[1] = { type: 'heading', id: 'one', level: 2, heading: 'Prices', anchor };
    section.blocks[2] = { type: 'action', id: 'two', label: 'See prices', href: '#prices' };
    const page = open(section), originals = typeof anchor === 'string' ? ['one'] : ['one', 'two'];
    linked(page.before);
    equal(page.drag(originals, 0, 120, true), '');
    const now = page.el.section;
    deepEqual(page.el.selected, originals.map(id => id + '-copy'));
    deepEqual(now.blocks.find(b => b.id === 'one'), section.blocks[1]);
    const copy = now.blocks.find(b => b.id === 'one-copy');
    ok(copy && copy.heading === 'Prices' && copy.level === 2);
    if (originals.length === 2) equal(now.blocks.find(b => b.id === 'two-copy')?.href, '#prices');
    linked(now);
    equal(copy.anchor, '', 'the copy has no link target yet');
    back(page, originals);
  });
}

function priced() {
  const section = article();
  section.blocks[1] = { type: 'heading', id: 'one', level: 2, heading: 'Costs', anchor: 'prices' };
  return section;
}

function block(section, id) {
  const found = section.blocks.find(b => b.id === id);
  ok(found, id);
  return found;
}

for (const contract of ['0.2', '0.1']) {
  test(contract + ' lets the author give the copy a link target and take it back', async () => {
    const { el, drag, before, stored } = open(priced());
    el.contract = contract;
    equal(el.contract, contract);
    equal(block(before, 'one').anchor, 'prices');
    /** @type {{ ops: any[], yes: (value: object) => void }[]} */ const requests = [];
    el.accept = ops => new Promise(yes => { requests.push({ ops, yes }); });
    const accept = async (previous) => {
      equal(requests.length, 1);
      deepEqual(el.section, previous, 'unchanged until the app answers');
      const request = requests.shift();
      ok(request);
      const saved = new Promise(done => el.addEventListener('bp-agility:ops', done, { once: true }));
      request.yes({ rev: String(stored.length), field_revs: {} });
      await saved;
      return request.ops;
    };
    equal(drag(['one'], 0, 120, true), '');
    const sent = await accept(before), copied = el.section;
    deepEqual(el.selected, ['one-copy']);
    deepEqual(block(copied, 'one'), block(before, 'one'));
    const copy = block(copied, 'one-copy');
    deepEqual(sent.find(op => op.op === 'insert-after')?.block, copy);
    equal(el.apply({ op: 'patch-block', id: 'one-copy', set: { anchor: 'offers' } }), true);
    const key = contract === '0.2' ? 'patch' : 'set';
    deepEqual((await accept(copied))[0][key], { anchor: 'offers' });
    const edited = el.section;
    equal(block(edited, 'one-copy').anchor, 'offers');
    equal(el.undo(), true);
    const inverse = await accept(edited);
    equal(copy.anchor, '');
    deepEqual(inverse[0][key], { anchor: '' });
    deepEqual(el.section, copied);
    equal(el.redo(), true);
    await accept(copied);
    deepEqual(el.section, edited);
    equal(stored.length, 5);
  });
}

/** The email of the page. */
const email = (/** @type {any} */ section) => inspectSection(section, undefined, section.blocks).html;
const count = (/** @type {string} */ html, /** @type {string} */ part) => html.split(part).length - 1;

test('a paragraph that owns prices-2 keeps it, and the link to it, in the email', () => {
  const section = priced();
  section.blocks[2] = { type: 'paragraph', id: 'two', text: 'More', anchor: 'prices-2' };
  section.blocks[3] = { type: 'action', id: 'three', label: 'See more', href: '#prices-2' };
  const page = open(section), whole = (html) => {
    equal(count(html, ' id="prices-2"'), 1);
    equal(count(html, 'href="#prices-2"'), 1);
  };
  whole(email(page.before));
  equal(page.drag(['one'], 0, 120, true), '');
  equal(block(page.el.section, 'one-copy').anchor, '');
  whole(email(page.el.section));
  back(page, ['one']);
});

test('a heading in another section keeps its link target on the published page', () => {
  const other = { ...article(), id: 'more' };
  other.blocks = other.blocks.map(b => ({ ...b, id: 'more-' + b.id }));
  other.blocks[1] = { type: 'heading', id: 'more-one', level: 2, heading: 'More', anchor: 'prices-2' };
  for (const frame of Object.values(other.layout.frames))
    frame.places = Object.fromEntries(Object.entries(frame.places).map(([id, place]) => ['more-' + id, place]));
  const names = (section) => {
    const drawn = renderPageShape({ id: 'home', draft: false, rev: 'r1', updatedAt: null, sections: [section, other],
      fields: [], readingOrder: [...readingOrder(section), ...readingOrder(other)] });
    equal(drawn.status, 200, JSON.stringify(drawn.findings));
    return ['prices', 'prices-2'].map(name => count(drawn.html, ` id="${name}"`));
  };
  const page = open(priced());
  deepEqual(names(page.before), [1, 1]);
  equal(page.drag(['one'], 0, 120, true), '');
  equal(block(page.el.section, 'one-copy').anchor, '');
  deepEqual(names(page.el.section), [1, 1]);
});

test('a target only the email takes stays with the original', () => {
  const section = priced();
  section.blocks[1].anchor = 'news&maps';
  section.blocks[2] = { type: 'action', id: 'two', label: 'See maps', href: '#news&maps' };
  const page = open(section), whole = (html) => {
    equal(count(html, ' id="news&amp;maps"'), 1);
    equal(count(html, 'href="#news&amp;maps"'), 1);
  };
  whole(email(page.before));
  equal(page.drag(['one'], 0, 120, true), '');
  equal(block(page.el.section, 'one').anchor, 'news&maps');
  equal(block(page.el.section, 'one-copy').anchor, '');
  whole(email(page.el.section));
  back(page, ['one']);
});

test('two copies of the same heading and a copy of the first copy', () => {
  const { el, drag, before, stored } = open(priced());
  equal(block(before, 'one').anchor, 'prices');
  equal(drag(['one'], 0, 120, true), '');
  deepEqual(el.selected, ['one-copy']);
  equal(drag(['one'], 0, 160, true), '');
  deepEqual(el.selected, ['one-copy-2']);
  equal(drag(['one-copy'], 0, 80, true), '');
  deepEqual(el.selected, ['one-copy-copy']);
  equal(stored.length, 4);
  const ids = ['one', 'one-copy', 'one-copy-2', 'one-copy-copy'];
  deepEqual(ids.map(id => block(el.section, id).anchor), ['prices', '', '', '']);
  deepEqual(headingTargets(el.section.blocks).map(({ id }) => id), ['one']);
  for (const step of [2, 1, 0]) {
    equal(el.undo(), true);
    deepEqual(el.section, stored[step]);
  }
  for (const step of [1, 2, 3]) {
    equal(el.redo(), true);
    deepEqual(el.section, stored[step]);
  }
});

test('several headings in one drag, and one without a link target gets none', () => {
  const section = priced();
  section.blocks[2] = { type: 'heading', id: 'two', heading: 'More', level: 2, anchor: { slug: 'PRICES' } };
  section.blocks[3] = { type: 'heading', id: 'three', heading: 'End', level: 2 };
  const page = open(section), ids = ['one', 'two', 'three'];
  equal(page.drag(ids, 0, 120, true), '');
  const now = page.el.section;
  for (const id of ids) deepEqual(block(now, id), block(page.before, id));
  for (const id of ['one-copy', 'two-copy']) equal(block(now, id).anchor, '');
  equal(Object.hasOwn(block(now, 'three-copy'), 'anchor'), false);
  back(page, ids);
});
