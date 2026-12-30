import assert from 'node:assert/strict';
import test from 'node:test';
import { auditTuiFocus, moveTuiFocus, planTuiFlow } from './tui-flow.js';

/** @returns {import('../ops/tui-transform.js').WebSection} */
function guide() {
  return {
    type: 'section', id: 'guide', blocks: [
      { id: 'title', type: 'heading', level: 1, heading: 'Island guide', binding: { field: 'page.title' } },
      { id: 'ferry', type: 'action', label: 'Find sailings', binding: { field: 'travel.booking-url', mode: 'link' } },
      { id: 'intro', type: 'paragraph', text: 'The harbour is near the station.' },
      { id: 'schedule', type: 'heading', level: 2, text: 'Schedule' },
      { id: 'reserve', type: 'button', label: 'Reserve', binding: { field: 'doc.travel.reserve', mode: 'link' } },
      { id: 'details', type: 'paragraph', binding: { field: 'travel.details' } },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: {
        wide: { cols: 24, ref: true, places: {
          title: { area: [1, 1, 2, 7] },
          ferry: { area: [1, 7, 2, 25] },
          intro: { area: [3, 1, 4, 25] },
          schedule: { area: [24, 1, 27, 25] },
          reserve: { area: [32, 1, 34, 25] },
          details: { area: [46, 1, 49, 25] },
        } },
        compact: { cols: 8, places: { title: { area: [1, 1, 2, 9] } } },
      },
    },
  };
}

const ids = ['title', 'ferry', 'intro', 'schedule', 'reserve', 'details'];
const paths = ['doc.page.title', 'doc.travel.booking-url', null, null, 'doc.travel.reserve', 'doc.travel.details'];

for (const { cols, rows, titleEnd, ferryRow, offsets } of [
  { cols: 80, rows: 24, titleEnd: 81, ferryRow: 2, offsets: [0, 0, 0, 2, 9, 24] },
  { cols: 100, rows: 32, titleEnd: 26, ferryRow: 1, offsets: [0, 0, 0, 0, 1, 16] },
  { cols: 160, rows: 48, titleEnd: 41, ferryRow: 1, offsets: [0, 0, 0, 0, 0, 0] },
]) {
  test(`${cols}x${rows} preserves reading order through pane reflow`, () => {
    const plan = planTuiFlow(guide(), { cols, rows });
    assert.deepEqual(plan.viewport, { cols, rows });
    assert.equal(plan.contentRows, 48);
    assert.equal(plan.frame, 'wide');
    assert.deepEqual(plan.targets.title.area, [1, 1, 2, titleEnd]);
    assert.deepEqual(plan.targets.ferry.area, [ferryRow, 1 + cols / 4, ferryRow + 1, cols + 1]);
    assert.deepEqual(plan.readingOrder, ids);
    assert.deepEqual(plan.focusOrder, ids);
    assert.deepEqual(ids.map((id) => plan.targets[id].blockId), ids);
    assert.deepEqual(ids.map((id) => plan.targets[id].bindingPath), paths);
    assert.deepEqual(plan.headings, [
      { blockId: 'title', level: 1, title: 'Island guide' },
      { blockId: 'schedule', level: 2, title: 'Schedule' },
    ]);
    assert.deepEqual(plan.findings, []);
    assert.deepEqual(auditTuiFocus(plan), []);
  });

  test(`${cols}x${rows} traverses every pane in both directions and exits`, () => {
    const plan = planTuiFlow(guide(), { cols, rows });
    let focus = moveTuiFocus(plan, 'Tab');
    for (const [index, blockId] of ids.entries()) {
      assert.deepEqual(focus, { blockId, bindingPath: paths[index], scrollTop: offsets[index] });
      focus = moveTuiFocus(plan, 'Tab', focus);
    }
    assert.deepEqual(focus, { blockId: null, bindingPath: null, scrollTop: offsets.at(-1) });

    for (let index = ids.length - 1; index >= 0; index--) {
      focus = moveTuiFocus(plan, 'Shift+Tab', focus);
      assert.deepEqual(focus, { blockId: ids[index], bindingPath: paths[index],
        scrollTop: Math.min(plan.targets[ids[index]].area[0] - 1, offsets.at(-1)) });
    }
    assert.deepEqual(moveTuiFocus(plan, 'Shift+Tab', focus), { blockId: null, bindingPath: null, scrollTop: 0 });
  });
}

test('reports an invalid level and jumps over missing headings in authored order', () => {
  const web = guide();
  web.blocks = [
    { id: 'start', type: 'heading', level: 1 },
    { id: 'copy', type: 'paragraph', level: 6 },
    { id: 'default', type: 'heading' },
    { id: 'jump', type: 'heading', level: 4 },
    { id: 'peer', type: 'heading', level: 4 },
    { id: 'up', type: 'heading', level: 2 },
    { id: 'invalid', type: 'heading', level: '3' },
    { id: 'last', type: 'heading', level: 4 },
  ];
  const plan = planTuiFlow(web);
  assert.deepEqual(plan.headings.map(({ blockId, level }) => [blockId, level]), [
    ['start', 1], ['default', 2], ['jump', 4], ['peer', 4], ['up', 2], ['last', 4],
  ]);
  assert.deepEqual(plan.findings.map(({ code, path, blockId }) => ({ code, path, blockId })), [
    { code: 'heading-skip', path: 'blocks[3].level', blockId: 'jump' },
    { code: 'heading-level', path: 'blocks[6].level', blockId: 'invalid' },
    { code: 'heading-skip', path: 'blocks[7].level', blockId: 'last' },
  ]);
  assert.ok(plan.readingOrder.includes('invalid'));
});

test('accepts a section beginning at a nested heading and flags levels outside the heading range', () => {
  const web = guide();
  web.blocks = [3, 4, 0, 7, 3.5, 5, 6].map((level, index) => ({ id: `h${index}`, type: 'heading', level }));
  const plan = planTuiFlow(web);
  assert.deepEqual(plan.headings.map(({ level }) => level), [3, 4, 5, 6]);
  assert.deepEqual(plan.findings.map(({ code, blockId }) => [code, blockId]), [
    ['heading-level', 'h2'], ['heading-level', 'h3'], ['heading-level', 'h4'],
  ]);
});

test('maps actions and bindings to canonical block IDs in a read-only projection', () => {
  const web = guide();
  const custom = { field: 'travel.booking-url', mode: /** @type {const} */ ('link'), token: 'external:booking' };
  web.blocks[1].binding = custom;
  web.blocks[4].disabled = true;
  web.blocks.push({ id: 'booking-link', type: 'link', binding: { field: 'travel.booking-url' } });
  const plan = planTuiFlow(web, { readOnly: true, frame: 'compact' });
  assert.equal(plan.frame, 'compact');
  assert.equal(plan.readOnly, true);
  assert.deepEqual(plan.targets.ferry, {
    blockId: 'ferry', type: 'action', area: [2, 1, 3, 81], editable: false,
    interactive: true, bindingPath: 'doc.travel.booking-url',
  });
  assert.deepEqual(plan.targets.title.area, [1, 1, 2, 81]);
  assert.equal(plan.targets.title.interactive, false);
  assert.equal(plan.targets.title.bindingPath, 'doc.page.title');
  assert.equal(plan.targets.reserve.interactive, false);
  assert.equal(plan.targets.reserve.bindingPath, 'doc.travel.reserve');
  assert.equal(plan.targets['booking-link'].interactive, true);
  assert.deepEqual(moveTuiFocus(plan, 'End'), {
    blockId: 'booking-link', bindingPath: 'doc.travel.booking-url', scrollTop: 0,
  });
  assert.equal(plan.targets.intro.bindingPath, null);
  assert.deepEqual(auditTuiFocus(plan), []);
});

test('rejects unsafe binding paths even with a valid display token', () => {
  const web = guide();
  const binding = { field: 'doc.constructor.owner', token: 'doc.travel.booking' };
  web.blocks[0].binding = binding;
  web.blocks[1].binding = { field: 'doc.' };
  const plan = planTuiFlow(web);
  assert.equal(plan.targets.title.bindingPath, null);
  assert.equal(plan.targets.ferry.bindingPath, null);
  assert.equal(plan.targets.ferry.interactive, true);
});

test('supports reading keys, explicit exit, and re-entry after a block is removed', () => {
  const plan = planTuiFlow(guide());
  const last = { blockId: 'details', bindingPath: 'doc.travel.details', scrollTop: 24 };
  const first = { blockId: 'title', bindingPath: 'doc.page.title', scrollTop: 0 };
  assert.deepEqual(moveTuiFocus(plan, 'Home', last), first);
  assert.deepEqual(moveTuiFocus(plan, 'End', first), last);
  assert.deepEqual(moveTuiFocus(plan, 'ArrowUp', first), first);
  assert.deepEqual(moveTuiFocus(plan, 'ArrowDown', last), last);
  assert.deepEqual(moveTuiFocus(plan, 'ArrowDown', first), {
    blockId: 'ferry', bindingPath: 'doc.travel.booking-url', scrollTop: 0,
  });
  assert.deepEqual(moveTuiFocus(plan, 'ArrowUp', last), {
    blockId: 'reserve', bindingPath: 'doc.travel.reserve', scrollTop: 24,
  });
  assert.deepEqual(moveTuiFocus(plan, 'Escape', last), { blockId: null, bindingPath: null, scrollTop: 24 });
  assert.deepEqual(moveTuiFocus(plan, 'Tab', { blockId: 'removed', scrollTop: 100 }), first);
  assert.deepEqual(moveTuiFocus(plan, 'ArrowUp'), last);
  assert.equal(moveTuiFocus(plan, 'Enter', first), undefined);
});

test('aligns a pane taller than the viewport at its first row', () => {
  const web = guide();
  web.layout.frames.wide.places.schedule.area = [24, 1, 56, 25];
  const plan = planTuiFlow(web);
  assert.deepEqual(moveTuiFocus(plan, 'Tab', { blockId: 'intro' }), {
    blockId: 'schedule', bindingPath: null, scrollTop: 23,
  });
});

test('audits a forward cycle and a reverse self-loop even when disconnected', () => {
  const plan = planTuiFlow(guide());
  const links = structuredClone(plan.focusLinks);
  links.intro.next = 'ferry';
  links.ferry.previous = 'ferry';
  links.reserve.previous = null;
  const findings = auditTuiFocus(plan, links);
  assert.deepEqual(findings.filter(({ code }) => code === 'focus-trap').map(({ path }) => path), [
    'focusLinks["intro"].next', 'focusLinks["ferry"].previous',
  ]);
  assert.deepEqual(findings.filter(({ code }) => code === 'focus-unreachable').map(({ path }) => path), [
    'focusLinks["schedule"].next', 'focusLinks["reserve"].next', 'focusLinks["details"].next',
    'focusLinks["schedule"].previous', 'focusLinks["intro"].previous',
    'focusLinks["ferry"].previous', 'focusLinks["title"].previous',
  ]);
});

test('reports missing destinations, unknown destinations, and early exit', () => {
  const plan = planTuiFlow(guide());
  const links = structuredClone(plan.focusLinks);
  delete links.title.next;
  links.ferry.next = 'unknown';
  links.reserve.previous = null;
  const findings = auditTuiFocus(plan, links);
  assert.deepEqual(findings.filter(({ code }) => code === 'focus-target').map(({ path }) => path), [
    'focusLinks["title"].next', 'focusLinks["ferry"].next',
  ]);
  assert.ok(findings.some(({ code, path }) => code === 'focus-unreachable' && path === 'focusLinks["title"].previous'));
  assert.equal(findings.some(({ code }) => code === 'focus-trap'), false);
});

test('diagnoses a route that reaches all panes in the wrong order', () => {
  const plan = planTuiFlow(guide());
  const links = structuredClone(plan.focusLinks);
  links.title.next = 'intro';
  links.intro.next = 'ferry';
  links.ferry.next = 'schedule';
  assert.deepEqual(auditTuiFocus(plan, links).map(({ code, blockId }) => [code, blockId]), [['focus-order', 'intro']]);
});

test('supports empty and single-stop sections without trapping either direction', () => {
  const web = guide();
  web.blocks = [];
  const empty = planTuiFlow(web);
  assert.deepEqual(empty.focusOrder, []);
  assert.deepEqual(empty.targets, {});
  assert.equal(empty.contentRows, 0);
  assert.deepEqual(moveTuiFocus(empty, 'Tab'), { blockId: null, bindingPath: null, scrollTop: 0 });
  assert.deepEqual(auditTuiFocus(empty), []);
  web.blocks = [{ id: '__proto__', type: 'link' }];
  const single = planTuiFlow(web);
  assert.equal(Object.hasOwn(single.targets, '__proto__'), true);
  assert.equal(single.targets.__proto__.bindingPath, null);
  assert.equal(moveTuiFocus(single, 'Shift+Tab').blockId, '__proto__');
  assert.equal(moveTuiFocus(single, 'Shift+Tab', { blockId: '__proto__' }).blockId, null);
  assert.equal(moveTuiFocus(single, 'Tab', { blockId: '__proto__' }).blockId, null);
  assert.deepEqual(auditTuiFocus(single), []);
  const loop = { ['__proto__']: { next: '__proto__', previous: null } };
  assert.deepEqual(auditTuiFocus(single, loop).map(({ code }) => code), ['focus-trap']);
});

test('plans deterministically from an unchanged section and returns detached cell areas', () => {
  const web = guide();
  const copy = structuredClone(web);
  const plan = planTuiFlow(web);
  assert.deepEqual(plan, planTuiFlow(web));
  assert.deepEqual(plan, JSON.parse(JSON.stringify(plan)));
  plan.targets.title.area[0] = 5;
  assert.deepEqual(web, copy);
});

test('rejects sizes outside the terminal viewport contract', () => {
  for (const rows of [0, -1, 24.5, Infinity]) assert.throws(() => planTuiFlow(guide(), { rows }), RangeError);
  assert.throws(() => planTuiFlow(guide(), { cols: 39 }), RangeError);
});
