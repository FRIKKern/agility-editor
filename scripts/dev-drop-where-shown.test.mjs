// A block lands where its dashed box stood, on a page where a row with a picture is many times taller than the others.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { CANVAS, DROPS, dropper, GHOST } from '../test-support/drops.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;

/** @param {import('node:test').TestContext} t */
async function start(t) {
  const port = await freePort(), server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const shot = async (/** @type {string} */ name) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
  };
  return { tab, shot, ...dropper(tab, server.url) };
}

// A window as tall as the page, so nothing scrolls; and one with 200 % text.
for (const [width, font] of [[1440, 16], [390, 16], [1440, 32], [390, 32]]) {
  test(`ten drops land where their dashed box stood, ${width} px, text ${font} px`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { open, drop } = await start(t);
    for (const [id, at, side] of DROPS) {
      await open(width, 4600, font);
      const did = await drop(id, at, side), name = `${id} ${side} ${at}`;
      t.diagnostic(`${name}: ${did.page} px down, ${did.across} px across, ${did.off} px off ${at}`);
      ok(did.saved && did.shown, `${name}: a drop with a dashed box`);
      ok(Math.abs(did.page) <= 1 && Math.abs(did.across) <= 1, `${name}: landed ${did.across}, ${did.page} px away`);
      ok(Math.abs(did.shown.w - did.landed.w) <= 1 && Math.abs(did.shown.h - did.landed.h) <= 1, `${name}: its size`);
      ok(Math.abs(did.off) <= 1, `${name}: ${did.off} px from where it was held`);
    }
  });
}

test('in an ordinary window: scrolled, over other words, and one Undo', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { tab: { evaluate, key }, open, block, next, box, carry, draft, wait, shot } = await start(t);
  const editor = "document.querySelector('bp-agility')";
  const note = () => evaluate("document.querySelector('[data-slot=agility-key-note]')?.textContent ?? ''");
  const areas = async () => (await draft()).section.layout.frames;
  for (const width of [1440, 390]) {
    await open(width, 900);
    await evaluate(`${editor}.select(['blue'])`); // The panel comes up, and the page settles, before anything is held.
    await evaluate(`document.querySelector('[data-block-id=red]').scrollIntoView({ block: 'start' });
      scrollBy(0, -120)`);
    const before = await areas(), kept = () => evaluate(`[scrollY,
      document.querySelector('${CANVAS}').getBoundingClientRect().height,
      document.querySelector('[data-block-id=red]').getBoundingClientRect().top]`);
    const still = await kept(), drawn = [];
    const held = await carry('blue', await next('red'),
      { during: async () => { drawn.push(await kept()); } });
    for (const each of drawn) deepEqual(each, still, `${width}: nothing moves while a block is carried`);
    // How many pages stand out of sight, and how much longer they make the one the author sees.
    const hidden = `(() => {
      const all = [...document.querySelectorAll('bp-agility > [inert]')], root = document.documentElement;
      const tall = root.scrollHeight;
      for (const each of all) each.style.display = 'none';
      const without = root.scrollHeight;
      for (const each of all) each.style.display = '';
      return [all.length, tall - without]; })()`;
    deepEqual(await evaluate(hidden), [1, 0], `${width}: one page out of sight, however far it was carried`);
    await shot(`carried-${width}`);
    await held.let();
    await wait(`${editor}.readOnly === false && !document.querySelector('${GHOST}')`);
    const landed = await block('blue');
    ok(Math.abs(landed.y + landed.scroll - held.shown.y - held.shown.scroll) <= 1, `${width}: where the box was`);
    equal(await note(), '', `${width}: nothing to say about a drop on free ground`);
    equal(await evaluate(`document.querySelectorAll('${CANVAS}').length`), 1, 'it is gone after the drop');
    await shot(`landed-${width}`);
    await evaluate(`${editor}.undo()`);
    await wait(`${editor}.readOnly === false`);
    deepEqual(await areas(), before, `${width}: one Undo`);
    // It goes in every other way a drag can end, and never makes the page longer.
    const ends = { Escape: () => key('Escape'), 'a lost pointer': () => evaluate(`(() => {
      const canvas = document.querySelector('${CANVAS}');
      canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })); })()`),
    'a page that is drawn anew': () => evaluate(`${editor}.section = ${editor}.section`) };
    for (const [how, end] of Object.entries(ends)) {
      const { let: drop } = await carry('blue', await next('red'));
      deepEqual(await evaluate(hidden), [1, 0], `${width}, ${how}: there while it is carried`);
      await end();
      equal((await evaluate(hidden))[0], 0, `${width}: gone after ${how}`);
      await drop();
      await wait(`${editor}.readOnly === false`);
    }

    await open(width, 3600);
    const title = await block('title'), over = await carry('blue', { x: title.x, y: title.y });
    await over.let();
    await wait(`${editor}.readOnly === false && !document.querySelector('${GHOST}')`);
    equal(await note(), 'Moved Image “Picture blue”. Overlaps Heading “A quiet day”: one hides part of the other.',
      `${width}: said once, as a key says it`);
    const on = await box('[data-block-id=blue]');
    ok(Math.abs(on.y - over.shown.y) <= 1, `${width}: over the title, as shown`);
  }
});

test('several at once, a copy, and a page stored as an article land where they were shown', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { tab: { evaluate }, open, block, next, box, carry, draft, wait } = await start(t);
  const settled = `document.querySelector('bp-agility').readOnly === false && !document.querySelector('${GHOST}')`;
  const near = (/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ what) => {
    for (const side of ['x', 'y', 'w', 'h']) {
      ok(Math.abs(a[side] - b[side]) <= 1, `${what}: ${side} ${a[side]} ${b[side]}`);
    }
  };
  for (const width of [1440, 390]) {
    await open(width);
    const note = await block('note');
    const two = await carry('note', await next('red'), { chosen: ['note', 'last'] });
    equal(await evaluate(`document.querySelectorAll('${GHOST}').length`), 2);
    const second = await box(`${GHOST} ~ ${GHOST}`);
    await two.let();
    await wait(settled);
    near(await block('note'), two.shown, `${width}: the first of two`);
    near(await block('last'), second, `${width}: the second of two`);
    ok(Math.abs((await block('note')).y - note.y) > 100, 'they were carried far');

    await open(width);
    const areas = async () => { const { section } = await draft(); return section.layout.frames; };
    const before = await areas(), copy = await carry('note', await next('lead'), { modifiers: 1 });
    await copy.let();
    await wait(`${settled} && !!document.querySelector('[data-block-id=note-copy]')`);
    near(await block('note-copy'), copy.shown, `${width}: a copy`);
    const frame = width === 390 ? 'compact' : 'wide';
    deepEqual((await areas())[frame].places.note, before[frame].places.note, 'the one it was made from stays');

    await open(width, 3600, 16, true);
    const held = await carry('blue', await next('red'));
    await held.let();
    await wait(settled);
    near(await block('blue'), held.shown, `${width}: on a page stored as an article`);
    ok(Math.abs((await block('blue')).y - (await block('red')).y) <= 1, `${width}: beside it`);
  }
});

test('letting go stores the box that was last drawn, and the box follows the page and its pictures', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { tab: { evaluate }, open, block, next, box, carry, mouse, wait } = await start(t);
  const settled = `document.querySelector('bp-agility').readOnly === false && !document.querySelector('${GHOST}')`;
  const frames = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))' +
    '.then(() => true)');
  const near = (/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ what) => {
    for (const side of ['x', 'y', 'w', 'h']) {
      const by = side === 'y' ? a.y + a.scroll - b.y - b.scroll : a[side] - b[side];
      ok(Math.abs(by) <= 1, `${what}: ${side} ${a[side]} ${b[side]}`);
    }
  };
  for (const width of [1440, 390]) {
    // A picture cropped around a point keeps its crop as a copy, and what is copied under it stands right below.
    await open(width, 4600, 16, false, ({ layout: { frames: all } }) => {
      for (const { places } of Object.values(all)) places.tall.focal = [0.5, 0.25];
    });
    const last = await block('last');
    const copy = await carry('tall', { x: (await block('tall')).x, y: last.y + last.h + 20 },
      { chosen: ['tall', 'note'], modifiers: 1 });
    const under = await box(`${GHOST} ~ ${GHOST}`);
    await copy.let();
    await wait(`${settled} && !!document.querySelector('[data-block-id=note-copy]')`);
    near(await block('tall-copy'), copy.shown, `${width}: a cropped picture, copied`);
    near(await block('note-copy'), under, `${width}: the words copied with it`);

    await open(width);
    const slid = await carry('note', await next('red')), at = await block('title');
    await mouse('mouseReleased', at.x + 24, at.y + 14);
    await wait(settled);
    near(await block('note'), slid.shown, `${width}: the pointer slid as it was lifted`);

    await open(width, 700);
    await evaluate("document.querySelector('[data-block-id=lead]').scrollIntoView({ block: 'center' })");
    const held = await carry('lead', { ...await block('title') });
    await evaluate('scrollBy(0, 160)');
    await frames();
    const gone = await box(GHOST);
    ok(gone.y + gone.scroll > held.shown.y + held.shown.scroll + 20, `${width}: the box goes with a page that scrolls`);
    await held.let();
    await wait(settled);
    near(await block('lead'), gone, `${width}: after a scroll, with the pointer at rest`);

    // The picture above it gets its size, and then fails: the box moves with it, and the pointer rests.
    await open(width);
    const waits = await carry('last', await next('note'));
    // What a picture that fails shows instead is lower than the picture.
    let top = waits.shown.y;
    for (const [event, down] of /** @type {[string, number][]} */ ([['load', 1], ['error', -1]])) {
      await evaluate(`(() => { const image = document.querySelector('bp-agility > [inert] [data-block-id=red] img');
        image.style.marginBottom = '200px'; image.dispatchEvent(new Event('${event}')); })()`);
      await frames();
      const now = await box(GHOST), by = (now.y - top) * down;
      ok(by > 20, `${width}: ${event}, ${by} px`);
      top = now.y;
      const ahead = await evaluate(`(() => { const top = (at) => document.querySelector(at).getBoundingClientRect().top;
        return top('bp-agility > [inert] [data-block-id=last]') - top('bp-agility > [inert] > *')
          + top('${CANVAS}'); })()`);
      ok(Math.abs(now.y - ahead) <= 1, `${width}: ${event}, where the block will stand`);
    }
    await waits.let();
    await wait(settled);
  }
});
