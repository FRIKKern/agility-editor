import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { mountPreviewRegion } from './preview-region.js';
import { surfaceParity } from './surface-parity-checks.js';
import { MAIL_PREVIEW, TUI_PREVIEW } from './surface-switch.js';
import { mailBody } from '../../test-support/mail-frame.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const POINTS = ['First point', 'Second point', 'Third point'];
const STEPS = { id: 'steps', type: 'list', ordered: true, items: ['Register', {
  text: 'Prepare', children: [{ type: 'list', items: ['Bring a notebook'] }] }, 'Arrive early'] };

/** The starting page, mail-ready, with a List added from "+ Block" and a numbered list after it. */
function page() {
  const section = createM1Page();
  Object.assign(section.blocks[2], { src: '/favicon.svg' });
  Object.assign(section.blocks[3], { href: '/guide' });
  const { state, blockIds: [list] } = instantiateTemplate('list',
    { section, doc: {}, schema: { type: 'document', fields: [] } });
  state.section.blocks.push(structuredClone(STEPS));
  return { section: state.section, list };
}

/** What a reader sees of each list on the Web canvas, in Email and in Terminal, for one saved section. */
function surfaces(/** @type {any} */ section) {
  const { document } = new JSDOM('<!doctype html><main></main><div class="details"></div>').window;
  const canvas = document.createElement('div');
  document.querySelector('main').append(canvas);
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null });
  const dock = /** @type {Element} */ (document.querySelector('.details'));
  const mail = mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview');
  const tui = mountPreviewRegion(dock, TUI_PREVIEW, 'tui-preview');
  for (const preview of [mail, tui]) {
    preview.sync(section);
    preview.setOpen(true);
  }
  const text = (/** @type {Element | null} */ node) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const block = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  return {
    web: (/** @type {string} */ id) => ({ tag: block(id)?.firstElementChild?.localName,
      items: [...(block(id)?.querySelectorAll(':scope > * > li') ?? [])].map((li) => li.firstChild?.textContent),
      label: block(id)?.getAttribute('aria-label') }),
    // Email's lists are real lists: each one's tag and start, and every item's own words, nested items in place.
    emailLists: [...mailBody(mail.region).querySelectorAll('td > ul, td > ol')]
      .map((list) => `${list.localName}${list.getAttribute('start') ?? ''}`),
    email: [...mailBody(mail.region).querySelectorAll('td li')].map((li) => li.firstChild?.textContent),
    emailStatus: text(mail.region.querySelector('[data-slot=agility-mail-preview-panel] > p[role=status]')),
    terminal: (tui.region.querySelector('pre')?.textContent ?? '').split('\n'),
    tuiStatus: text(tui.region.querySelector('[data-slot=agility-tui-audit]')),
  };
}

test('"+ Block → List" adds a list the Web canvas, Email and Terminal all draw as a list, never its id', () => {
  const { section, list } = page();
  const shown = surfaces(section);
  deepEqual(shown.web(list), { tag: 'ul', items: POINTS, label: `List: ${POINTS[0]}` });
  deepEqual(shown.web('steps'), { tag: 'ol', items: ['Register', 'Prepare', 'Arrive early'], label: 'List: Register' });
  equal(shown.emailStatus, 'Email preview ready.');
  deepEqual(shown.emailLists, ['ul', 'ol']);
  deepEqual(shown.email, [...POINTS, 'Register', 'Prepare', 'Bring a notebook', 'Arrive early']);
  const listRows = shown.terminal.map((line) => line.slice(2, -2).trimEnd())
    .filter((row) => /^ *(?:[•◦]|\d+\.) /.test(row));
  deepEqual(listRows, [
    ...POINTS.map((words) => `  • ${words}`),
    '  1. Register', '  2. Prepare', '     ◦ Bring a notebook', '  3. Arrive early',
  ]);
  ok(!shown.terminal.some((line) => line.includes(list) || line.includes(STEPS.id)), 'no pane shows a list id');
  ok(shown.tuiStatus.includes('Terminal layout looks good.'), shown.tuiStatus);
});

test('list parity reports starter words and gives a field only when one item needs editing', () => {
  const { section, list } = page();
  const block = section.blocks.find(({ id }) => id === list);
  const starter = { blockId: list, message: 'Still uses starter words.', fix: undefined, fieldIndex: undefined,
    groups: undefined, stops: undefined };
  const named = () => {
    const { email, tui } = surfaceParity(section);
    return [...email.differences, ...tui.differences]
      .filter(({ blockId }) => [list, 'steps'].includes(blockId ?? ''));
  };
  deepEqual(named(), [starter, starter]);
  block.items = ['Water seedlings', POINTS[1], 'Label pots'];
  const oneItem = { ...starter, fix: 'list-item', fieldIndex: 1 };
  deepEqual(named(), [oneItem, oneItem]);
  block.items[1] = 'Check for new growth';
  deepEqual(named(), []);
});

test('list parity keeps the starter words of a checked task, and the field of a plain one beside it', () => {
  const { section, list } = page();
  const block = /** @type {any} */ (section.blocks.find(({ id }) => id === list));
  const starter = { blockId: list, message: 'Still uses starter words.', fix: undefined, fieldIndex: undefined,
    groups: undefined, stops: undefined };
  const rows = (/** @type {unknown[]} */ items) => {
    Object.assign(block, { task: true, items });
    const { email, tui } = surfaceParity(section);
    return [email, tui].map(({ differences }) =>
      differences.filter(({ blockId, message }) => blockId === list && message === starter.message));
  };
  const oneItem = { ...starter, fix: 'list-item', fieldIndex: 1 };
  deepEqual(rows(['Water seedlings', POINTS[1]]), [[oneItem], [oneItem]]);
  deepEqual(rows(['Water seedlings', { text: POINTS[1], checked: true }]), [[starter], [starter]]);
  deepEqual(rows(['Water seedlings', POINTS[1], { text: POINTS[2], checked: true }]), [[oneItem], [oneItem]]);
  const nested = { text: 'Label pots', children: [{ type: 'list', items: [POINTS[1]] }] };
  deepEqual(rows(['Water seedlings', nested]), [[], []]);
  deepEqual(rows(['Water seedlings', { text: 'Label pots', checked: true }]), [[], []]);
});

test('a bound list shows its placeholder on Web; readers miss it, never its stored items, until it has a value', () => {
  const { section } = page();
  Object.assign(/** @type {any} */ (section.blocks.at(-1)), { binding: { field: 'steps' } });
  const shown = surfaces(section), words = '[steps: no value yet]';
  equal(shown.web('steps').tag, 'p');
  for (const reader of [shown.email, shown.terminal]) {
    ok(!reader.some((line) => line.includes(words) || line.includes('Register')), reader.join('\n'));
  }
  const { email, tui } = surfaceParity(section);
  const missed = { blockId: 'steps', fix: 'binding', message: 'No value yet. Readers won’t see it.' };
  deepEqual([...email.differences, ...tui.differences].filter(({ blockId }) => blockId === 'steps'), [missed, missed]);
});
