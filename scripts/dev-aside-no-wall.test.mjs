// In Chrome with a mouse, at 1440 px: a text is pulled aside by hand, and then a picture is carried past it, up and
// down, and moved past it with Alt and the arrows. The text keeps its place sideways, and one Undo takes each back.
// With AGILITY_EVIDENCE_DIR set it saves aside-<what>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { carry, editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const TEXT = 'b4', PICTURE = 'b5', ALT = 1, HIGH = 900, rect = 'getBoundingClientRect()';

test('a picture goes past a text that stands aside, by hand and by key, both ways', OPTIONS, async (t) => {
  const me = await openPage(t, 8), { evaluate, key, mouse, order, paint, send, spot } = me;
  const dir = process.env.AGILITY_EVIDENCE_DIR;
  const shot = async (/** @type {string} */ what) => {
    if (!dir) return;
    await mkdir(dir, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `aside-${what}.png`), Buffer.from(data, 'base64'));
  };
  const landed = () => until(() => evaluate(`${editor}.readOnly === false
    && !document.querySelector('[data-held], [data-slot=agility-ghost]')
    && !document.getAnimations().some((one) => one.effect.getKeyframes().some((k) => k.transform))`), Boolean);
  /** The text's columns, and where its words begin in the window. */
  const across = () => evaluate(`(() => {
    const [, from, , to] = ${editor}.section.layout.frames.wide.places.${TEXT}.area;
    return [from, to, Math.round(${node(TEXT)}.firstElementChild.${rect}.left)]; })()`);
  const change = async (/** @type {string} */ was) => {
    const now = await until(order, (/** @type {string} */ next) => next !== was);
    await landed();
    return now;
  };

  await evaluate(`${node(TEXT)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await paint();
  const start = await order(), column = await across(), hold = await spot(TEXT);
  await carry(me, hold, { x: hold.x + 130, y: hold.y + 4 }, 10);
  await mouse('mouseReleased', { x: hold.x + 130, y: hold.y + 4 });
  await until(across, (/** @type {number[]} */ now) => now?.[0] > column[0]);
  // Read once it has come to rest: on its way there the words are still off to the side.
  await landed();
  const aside = await across();
  equal(await order(), start, 'only sideways');
  ok(aside[1] > 21, `it reaches out of the column: ${aside}`);
  await shot('text');

  const both = start.replace(`${TEXT},${PICTURE}`, `${PICTURE},${TEXT}`);
  for (const [way, want] of /** @type {const} */ ([[-1, both], [1, start]])) {
    const was = await order();
    // The edge the picture goes past the text with stands in the middle of the window.
    const from = await evaluate(`(() => { const edge = (r) => ${way} < 0 ? r.top : r.bottom;
      scrollBy({ top: edge(${node(PICTURE)}.${rect}) - ${HIGH / 2}, behavior: 'instant' });
      const r = ${node(PICTURE)}.${rect};
      return { x: r.left + r.width / 2, y: edge(r) - ${way} * 60 }; })()`);
    await paint();
    const far = await evaluate(`(() => { const r = ${node(TEXT)}.${rect}, p = ${node(PICTURE)}.${rect};
      return (r.top + r.bottom) / 2 - (${way} < 0 ? p.top : p.bottom) + ${way} * 6; })()`);
    const to = { x: from.x, y: from.y + far };
    await mouse('mouseMoved', from);
    await carry(me, from, to, 12);
    equal(await evaluate(`document.querySelectorAll('[data-slot=agility-place]').length`), 1, 'its place stands open');
    await shot(way < 0 ? 'carried-up' : 'carried-down');
    await mouse('mouseReleased', to);
    equal(await change(was), want, way < 0 ? 'carried up' : 'carried down');
    deepEqual((await across()).slice(0, 2), aside.slice(0, 2), 'the text keeps its columns');
    equal((await across())[2], aside[2], 'and its place in the window');
    await evaluate(`${editor}.undo()`);
    equal(await change(want), was, 'one Undo');
    await evaluate(`${editor}.redo()`);
    equal(await change(was), want);
  }

  await evaluate(`${editor}.focusBlock('${PICTURE}')`);
  for (const [name, want] of /** @type {const} */ ([['ArrowUp', both], ['ArrowDown', start]])) {
    const was = await order();
    await key(name, name, ALT);
    equal(await change(was), want, `Alt and ${name}`);
    deepEqual(await across(), aside);
    equal(await evaluate('document.activeElement.dataset.blockId'), PICTURE, 'the focus stays on it');
    await shot(name === 'ArrowUp' ? 'alt-up' : 'alt-down');
    // Longer than a held Alt counts as one step.
    await sleep(700);
    await evaluate(`${editor}.undo()`);
    equal(await change(want), was, 'one Undo');
    await evaluate(`${editor}.redo()`);
    await change(was);
  }
});
