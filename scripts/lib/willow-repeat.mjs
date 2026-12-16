import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { MOD, PAINT } from './keyboard-journey.mjs';

async function repeat(send, touch, x, y) {
  if (!touch) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const clickCount of [1, 2]) {
    if (clickCount === 2) await wait(touch ? 300 : 120);
    if (touch) {
      await send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x, y, id: 0, radiusX: 5, radiusY: 5 }],
      });
      await wait(65);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      const mouse = { x, y, button: 'left', clickCount };
      await send('Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed', buttons: 1 });
      await wait(60);
      await send('Input.dispatchMouseEvent', { ...mouse, type: 'mouseReleased', buttons: 0 });
    }
  }
}

// These are the two presses on the opening page. Chrome may send a dblclick to the old
// host even though the second press has already focused the editor inside it.
export async function checkRepeat(t, { send, evaluate, saved, reload, box, type, press, shot }, width) {
  const touch = width === 390;
  if (touch) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  const cases = touch
    ? [['h1', 'h1', 175, 266], ['story', 'p:nth-child(3)', 175, 705], ['house', 'h2', 140, 450]]
    : [['h1', 'h1', 398, 356], ['story', 'p:first-child', 600, 582]];
  let rev = 1;
  const original = await saved(rev);
  for (const [id, tag, x, y] of cases) {
    await reload();
    assert.deepEqual(await evaluate('[innerWidth, innerHeight, scrollY]'), [width, 900, 0]);
    const host = `[data-block-id=${id}] ${tag}`;
    const before = (await box(host)).height;
    assert.ok(before > 0);
    const words = await evaluate(`document.querySelector('${host}').textContent`);
    await evaluate(`window.events = [];
      for (const event of ['dblclick', 'focusin', 'focusout']) document.addEventListener(event, e => {
        if (e.isTrusted && (event === 'dblclick' || e.target.matches('textarea'))) events.push(event);
      }, true); true`);
    await repeat(send, touch, x, y);
    await evaluate(PAINT);
    const focused = () => evaluate(`document.querySelectorAll('textarea').length === 1
      && document.activeElement.matches('${host} textarea') && document.activeElement.offsetHeight > 0`);
    const after = (await box(host)).height;
    const events = await evaluate('window.events');
    t.diagnostic(JSON.stringify({ width, id, before, after, events }));
    assert.ok(after > 0 && await focused(), id + ' must retain one visible, focused editor');
    assert.deepEqual(events.filter(e => e !== 'dblclick'), ['focusin']);
    // The desktop passage can lose its original click target when the inline bold run is replaced.
    if (touch || id === 'h1') assert.ok(events.includes('dblclick'));
    await type('xyz');
    assert.ok(await focused());
    const typed = await evaluate('document.activeElement.value');
    assert.match(typed, /xyz/);
    assert.equal(typed.replace('xyz', ''), words);
    await shot('repeat-' + id);
    await press('Enter', id === 'story' ? MOD : 0);
    await saved(++rev);
    assert.equal(await evaluate(`document.querySelector('${host}').textContent`), typed);
    await press('z', MOD);
    assert.deepEqual(await saved(++rev), original);
  }
}
