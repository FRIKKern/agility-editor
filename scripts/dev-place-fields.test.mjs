// A block moves and resizes without a drag (WCAG 2.5.7), and each resize handle is big enough to press (2.5.8), in
// headless Chrome at 390 and 1440, light and dark, 100 % and 200 % text.
// - Handles: each selected block's handles are scanned point by point (the sheet hidden) for the box that takes their
//   presses. Each takes a whole 24 px square, and in a block 70 px or more each way the three never share a point.
// - Fields: a click on the heading and on Layout (it keeps the focus, and Row is one Tab away), then clicks and
//   typing in its fields: Column span, then Column, each with a click on Apply layout. Each lands in the frame being
//   edited, and one click on Undo takes each back. A field focused by a click shows whole below the inspector's top
//   fade, clear of the pinned Apply row; typing, its control stays whole below the fade. Tab from Column span shows
//   Apply layout's ring whole in the window. A column past the last and an empty row keep their field's own words
//   and apply nothing.
// AGILITY_EVIDENCE_DIR has place-fields-<width>-<font>-<scheme>-<step>.png, handles-<case>.json,
// focus-<case>.json.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, MOD, PAINT, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const OPEN = '.inspector [data-slot=agility-place-disclosure]';
const PLACE = `${OPEN} [data-slot=agility-place-inspector]`;
const APPLY = `${PLACE} ui-button[aria-label="Apply layout"]`;
const UNDO = 'bp-agility ui-button[aria-label=Undo] [data-slot=button]';
const CASES = [390, 1440].flatMap((width) => [16, 32].flatMap((font) => ['light', 'dark'].map((scheme) => ({
  width, font, scheme, name: `${width}-${font}-${scheme}`,
}))));

// The box of points that land on each handle of the selected block, scanned at 1 px across 48 px round its middle.
const HANDLES = `(() => {
  const handles = [...document.querySelectorAll('bp-agility [aria-selected=true] > [data-resize]')];
  const block = handles[0].parentElement.getBoundingClientRect();
  return handles.map((handle) => {
    const r = handle.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
    const xs = [], ys = [], points = [];
    for (let x = cx - 24; x < cx + 24; x++) for (let y = cy - 24; y < cy + 24; y++) {
      if (document.elementFromPoint(x + 0.5, y + 0.5)?.closest('[data-resize]') !== handle) continue;
      xs.push(x); ys.push(y); points.push(x * 4096 + y);
    }
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1];
    return { edge: handle.dataset.resize, w: box[2] - box[0], h: box[3] - box[1], points,
      block: [Math.round(block.width), Math.round(block.height)] };
  });
})()`;

// The focused field and control: the inspector's edge, the line under its top fade (when scrolled), its bottom, and
// whether a pinned Apply row overlaps the field.
const FOCUS = `(() => {
  const control = document.activeElement.getBoundingClientRect();
  const field = document.activeElement.closest('[data-slot=field]').getBoundingClientRect();
  const sheet = document.querySelector('.inspector'), aside = sheet.getBoundingClientRect();
  const row = document.querySelector('[data-slot=agility-block-actions]').getBoundingClientRect();
  const panel = document.activeElement.closest('.panel');
  const fade = sheet.scrollTop > 0 ? parseFloat(getComputedStyle(panel, '::before').height) || 0 : 0;
  const edge = Math.max(0, aside.top + sheet.clientTop), bottom = Math.min(innerHeight, aside.bottom);
  const covered = row.height > 0 && row.top < field.bottom && field.top < row.bottom
    && row.left < field.right && field.left < row.right;
  const r = Math.round;
  return { field: [r(field.top), r(field.bottom)], control: [r(control.top), r(control.bottom)], edge: r(edge),
    clear: r(edge + fade), bottom: r(bottom), covered };
})()`;

/** @param {import('node:test').TestContext} t @param {(tab: any, c: typeof CASES[number]) => Promise<void>} each */
async function everyCase(t, each) {
  const tab = await journeyTab(t);
  const { send, evaluate, server } = tab;
  for (const c of CASES) {
    await t.test(c.name, async () => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Emulation.setDeviceMetricsOverride',
        { width: c.width, height: c.width < 600 ? 844 : 900, deviceScaleFactor: 1, mobile: false });
      await send('Page.setFontSizes', { fontSizes: { standard: c.font, fixed: Math.round(c.font * 13 / 16) } });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: c.scheme }] });
      const body = JSON.stringify({ section: createM1Page(), fields: [] });
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
      await waiter(evaluate)(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
      await evaluate('document.fonts.ready.then(() => true)');
      await each(tab, c);
    });
  }
}

test('each resize handle takes presses on a 24 px square, apart from the others in a block 70 px or more', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  await everyCase(t, async ({ evaluate }, c) => {
    await evaluate("document.querySelector('.inspector').style.visibility = 'hidden'");
    const found = [];
    for (const id of await evaluate(`${EDITOR}.section.blocks.map((b) => b.id)`)) {
      await evaluate(`${EDITOR}.select([${JSON.stringify(id)}]);
        document.querySelector('bp-agility [data-block-id="${id}"]').scrollIntoView({ block: 'center' })`);
      await evaluate(PAINT);
      const handles = await evaluate(HANDLES);
      const shared = handles.flatMap((a, i) => handles.slice(i + 1).filter((b) => b.points.some((p) => a.points
        .includes(p))).map((b) => `${a.edge}/${b.edge}`));
      found.push({ id, block: handles[0].block, handles: handles.map(({ edge, w, h, points }) =>
        ({ edge, w, h, points: points.length })), shared });
    }
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (dir) await mkdir(dir, { recursive: true }).then(() =>
      writeFile(join(dir, `handles-${c.name}.json`), JSON.stringify(found, null, 1)));
    for (const { id, block: [w, h], handles, shared } of found) {
      for (const handle of handles) {
        assert.ok(h < 48 && handle.edge !== 'e' ? !handle.points : handle.w >= 24 && handle.h >= 24,
          `${id} ${JSON.stringify(handle)}`);
      }
      if (w >= 70 && h >= 70) assert.deepEqual(shared, [], `${id} ${w}×${h}`);
    }
  });
});

test('Placement fields move and resize the heading with clicks and typing, and Undo takes each back', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  await everyCase(t, async (tab, c) => {
    const { evaluate, send } = tab;
    const wait = waiter(evaluate);
    const { press } = keyboard(send);
    const click = async (/** @type {string} */ selector) => {
      await evaluate(PAINT); // after the sheet's focus fit
      const [x, y] = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)}), sheet = el.closest('.inspector');
        // As an author scrolls the sheet: below its top fade, above the pinned row.
        const top = el.getBoundingClientRect().top - (sheet?.getBoundingClientRect().top ?? 0) - 80;
        if (sheet) sheet.scrollBy({ top, behavior: 'instant' });
        else el.scrollIntoView({ block: 'nearest' });
        const r = el.getBoundingClientRect();
        return [r.left + Math.min(r.width / 2, 12), r.top + r.height / 2];
      })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
      await evaluate(PAINT);
    };
    const field = (name) => `${PLACE} input[name=${name}]`;
    const whole = (f, [top, end]) => top >= f.clear && end <= f.bottom && !f.covered;
    const type = async (name, words) => {
      await click(field(name));
      await wait(is(field(name)));
      // Clicked: the field, label too, is whole below the top fade, clear of the Apply row.
      const at = await evaluate(FOCUS);
      assert.ok(whole(at, at.field), `${name} ${JSON.stringify(at)}`);
      await press('a', MOD);
      if (words) await send('Input.insertText', { text: words });
      else await press('Delete');
      await evaluate(PAINT);
      // Typed: the control stays whole too.
      const typed = await evaluate(FOCUS);
      seen.push({ step: `${name}=${words}`, clicked: at, typed });
      assert.ok(whole(typed, typed.control), `${name} typed ${JSON.stringify(typed)}`);
    };
    /** @type {object[]} */ const seen = [];
    const area = `(() => { const s = ${EDITOR}.section, f = ${EDITOR}.frame;
      return [f, JSON.stringify((s.layout.frames[f].places ?? {}).h1?.area)]; })()`;

    await click('bp-agility [data-block-id=h1]');
    const toggle = '.inspector [data-slot=agility-place-toggle] > span';
    await wait(`!document.querySelector(${JSON.stringify(toggle)}).parentElement.hidden`);
    assert.equal(await evaluate(`document.querySelector('${toggle}').getAttribute('aria-expanded')`), 'false');
    await click(toggle);
    await wait(`document.querySelector('${toggle}').getAttribute('aria-expanded') === 'true'`);
    assert.ok(await evaluate(is(toggle)), 'focus stays');
    await press('Tab'); // Delete block, last in the row
    await press('Tab');
    await wait(is(`${PLACE} input[name=row]`));
    const [frame, start] = await evaluate(area);
    assert.equal(await evaluate(`document.querySelector('${PLACE} [data-slot=agility-place-status]').textContent`),
      `Changes the ${frame === 'wide' ? 'Wide' : 'Compact'} layout`);
    const steps = [];
    await type('colSpan', '4');
    await press('Tab');
    await evaluate(PAINT);
    const ring = await evaluate(`${is(`${APPLY} *`)} && (({ top, bottom }) => [top, innerHeight - bottom])(
      document.activeElement.getBoundingClientRect())`);
    assert.ok(ring && Math.min(...ring) >= 4, `ring ${ring}`);
    await saveEvidence(tab, `place-fields-${c.name}-ring`);
    await click(`${APPLY} [data-slot=button]`);
    await wait(`${area}[1] !== ${JSON.stringify(start)}`);
    steps.push((await evaluate(area))[1]);
    await type('col', '3');
    await saveEvidence(tab, `place-fields-${c.name}-typed`);
    await click(`${APPLY} [data-slot=button]`);
    await wait(`${area}[1] !== ${JSON.stringify(steps[0])}`);
    steps.push((await evaluate(area))[1]);
    const [r0, c0, r1] = JSON.parse(start);
    assert.deepEqual(steps.map((s) => JSON.parse(s)), [[r0, c0, r1, c0 + 4],
      [r0, 3, r1, 7]]);
    await saveEvidence(tab, `place-fields-${c.name}-moved`);
    // One Undo a step: the move, then the resize.
    for (const back of [steps[0], start]) {
      await click(UNDO);
      await wait(`${area}[1] === ${JSON.stringify(back)}`);
    }
    // Out of range, then empty: the field's words; Apply layout off.
    for (const [name, words, says] of [['col', '99', 'Enter a whole column number from 1 to '],
      ['row', '', 'Enter a whole row number of 1 or more.']]) {
      await type(name, words);
      const [hidden, said, off] = await evaluate(`[...((e) => [e.hidden, e.textContent])(document.activeElement
        .closest('[data-slot=field]').querySelector('[data-slot=field-error]')), document.querySelector('${APPLY}')
        .hasAttribute('disabled')]`);
      assert.ok(!hidden && said.startsWith(says) && off, `${name}: ${said} ${off}`);
      await saveEvidence(tab, `place-fields-${c.name}-${words ? 'wrong' : 'empty'}`);
    }
    assert.equal((await evaluate(area))[1], start, 'nothing applied');
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (dir) await writeFile(join(dir, `focus-${c.name}.json`), JSON.stringify(seen, null, 1));
  });
});
