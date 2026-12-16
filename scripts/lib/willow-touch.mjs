import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { EDITOR, PAINT } from './keyboard-journey.mjs';

// Read from the opening photo to the quay, then scroll back through the same passage.
export async function checkTouch(t, { send, evaluate, draft, shot, box, reload }) {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await evaluate(PAINT);
  const start = await draft();
  assert.equal(start.rev, '1');
  assert.deepEqual(await evaluate('[innerWidth,innerHeight]'), [390, 900]);
  const touch = (type, y = 0) => send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x: 160, y, id: 1, radiusX: 4, radiusY: 4 }],
  });
  const tap = async y => {
    await touch('touchStart', y);
    await wait(60);
    await touch('touchEnd');
    await wait(150);
  };
  const swipe = async (from, to, name) => {
    await touch('touchStart', from);
    for (let i = 1; i <= 18; ++i) {
      await touch('touchMove', from + (to - from) * i / 18);
      await wait(22);
    }
    await wait(130);
    await touch('touchEnd');
    await wait(350);
    await evaluate(PAINT);
    await shot('touch-' + name);
    const state = await draft();
    const live = await evaluate(`({ y: scrollY, selected: ${EDITOR}.selected, section: ${EDITOR}.section })`);
    t.diagnostic(JSON.stringify({ name, y: live.y, selected: live.selected, rev: state.rev,
      area: state.section.layout.frames.compact.places.story.area }));
    return { state, ...live };
  };
  const unchanged = ({ state, selected, section }, ids) => {
    assert.equal(state.rev, start.rev);
    assert.deepEqual(selected, ids);
    let end = 1;
    for (const { id } of section.blocks) {
      const [row, , bottom] = section.layout.frames.compact.places[id].area;
      assert.ok(row >= end, id + ' overlaps an earlier block');
      end = bottom;
    }
    assert.deepEqual(section, start.section);
    assert.deepEqual(state, start);
  };
  await evaluate(`window.changes = []; ${EDITOR}.addEventListener('bp-agility:select',
    () => window.changes.push(${EDITOR}.selected)); true`);
  const first = await swipe(815, 395, 'up');
  const second = await swipe(435, 265, 'up-again');
  const back = await swipe(290, 780, 'back');
  assert.ok(first.y > 300 && second.y >= first.y && back.y < 30);
  for (const sample of [first, second, back]) unchanged(sample, []);
  assert.deepEqual(await evaluate('window.changes'), []);
  await reload();
  assert.deepEqual(await draft(), start);
  assert.deepEqual(await evaluate(EDITOR + '.section'), start.section);

  // A tap still selects. A selected passage must remain scrollable in either direction.
  await tap(730);
  assert.deepEqual(await evaluate(EDITOR + '.selected'), ['story']);
  const selected = await swipe(815, 395, 'selected');
  unchanged(selected, ['story']);
  assert.ok(selected.y > 300);
  const bar = '[data-slot=agility-bar]';
  const house = '[data-block-id=house]';
  const heading = await box(house);
  await tap(heading.top + heading.height / 2);
  assert.deepEqual(await evaluate(EDITOR + '.selected'), ['house']);
  const dock = await box(bar);
  assert.ok(dock.top > heading.bottom && dock.bottom <= (await box('footer')).top);
  await shot('touch-toolbar');
  unchanged(await swipe(290, 780, 'selected-back'), ['house']);
  const atTop = await box(house);
  assert.ok((await box(bar)).bottom < atTop.top);
  await tap(atTop.top + atTop.height / 2);
  assert.equal(await evaluate('document.activeElement.matches("textarea")'), true);
  assert.deepEqual(await draft(), start);
}
