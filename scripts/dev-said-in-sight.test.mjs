// In Chrome, in the Paper app (examples/paper-consumer): what the bar says is seen when it is said, also where the bar
// is out of sight. At 390 px with text at 200 % and at 1440 px, with the page scrolled past the bar, the editor lower
// than the window, a parent that would cut the line or move it, a bar of the app's own, an app with a plain header over
// a part that scrolls or over an editor that does, the caret near the top, and the phone turned. The line is
// whole and on top, it is read out once, and nothing on the page moves.
// A phone's keyboard can't be opened in Chrome without a window: test/said-in-sight.test.mjs makes one up.
// AGILITY_EVIDENCE_DIR keeps pictures.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const WORDS = 'Moved to row 3 of 9.', CANVAS = `document.querySelector('[data-slot=agility-canvas]')`;
const say = (/** @type {string} */ words) => `import('/editor/element/key-note.js').then(({ sayKey }) =>
  sayKey(${CANVAS}, ${JSON.stringify(words)}))`;
/** The line as an eye meets it, and where the page stands. */
const LOOK = `(() => {
  const line = document.querySelector('[data-slot=agility-said-line]'), hold = line.parentElement;
  const part = [...line.children].find((box) => box.checkVisibility() && box.textContent.trim());
  const words = part?.querySelector('p'), r = words?.getBoundingClientRect(), presses = line.style.pointerEvents;
  line.style.pointerEvents = 'auto';
  const hit = r && document.elementFromPoint(r.left + 6, (r.top + r.bottom) / 2);
  line.style.pointerEvents = presses;
  const text = document.querySelector('[data-slot=agility-text]')?.getBoundingClientRect();
  const over = r && document.elementFromPoint(r.left + 6, (r.top + r.bottom) / 2);
  return { words: words?.textContent ?? '', up: line.matches(':popover-open'), top: r?.top, bottom: r?.bottom,
    whole: !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
      && words.scrollWidth <= words.clientWidth + 1,
    over: !!hit && line.contains(hit), through: !!over && !line.contains(over),
    y: scrollY + document.querySelector('main').scrollTop + ${EDITOR}.scrollTop,
    canvas: ${CANVAS}.getBoundingClientRect().top,
    hold: hold.offsetHeight,
    place: hold.getBoundingClientRect().top, text: text && [text.top, text.bottom], read: window.read }; })()`;
/** The app's own header: it neither is fixed nor sticks. */
const HEAD = `const top = document.createElement('div');
  top.id = 'app-head';
  top.innerHTML = '<button>Back</button> The app <button>Save</button>';
  top.style.cssText = 'block-size:64px;background:gold;color:black';
  document.body.prepend(top);
  document.querySelector('#publish').hidden = true;`;
const REST = 'new Promise((done) => setTimeout(done, 500))';

for (const [width, height, size] of [[390, 844, 32], [1440, 900, 16]]) {
  test(`in an app at ${width} px, ${size} px text, what the bar says is seen when it is said`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const server = createServer(paperHandler({}));
    await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    const port = await freePort();
    ok(await startTestChrome(t, port, { mouse: width > 600 }), 'the test owns Chrome');
    const tab = await openTab(port), { evaluate, send } = tab;
    t.after(() => tab.close());
    const view = (/** @type {number} */ wide, /** @type {number} */ high) => send(
      'Emulation.setDeviceMetricsOverride', { width: wide, height: high, deviceScaleFactor: 1, mobile: false });
    const look = async () => { await evaluate(REST); return evaluate(LOOK); };
    const shot = async (/** @type {string} */ name) => {
      if (!process.env.AGILITY_EVIDENCE_DIR) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(process.env.AGILITY_EVIDENCE_DIR, `in-sight-${width}-${size}-${name}.png`),
        Buffer.from(data, 'base64'));
    };
    const go = async (/** @type {string} */ url) => {
      t.diagnostic(`to ${url}`); // the last one named is where a navigation hangs
      equal((await send('Page.navigate', { url })).errorText, undefined, url);
    };
    /** A fresh app with room to scroll, its canvas `at` px down the window. */
    const open = async (at = 10, more = '') => {
      // The app before is left, and gone, before anything else is asked of the tab.
      await go('about:blank');
      await until(() => evaluate(`location.href === 'about:blank' && document.readyState === 'complete'`)
        .catch(() => false), 'the empty page', 30000);
      await view(width, height);
      await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
      const { port: on } = /** @type {import('node:net').AddressInfo} */ (server.address());
      await go(`http://127.0.0.1:${on}/`);
      await until(() => evaluate(`document.querySelector('#status')?.dataset.state === 'ready'
        && document.readyState === 'complete'`).catch(() => false), 'Paper', 30000);
      await evaluate(`(() => {
        document.querySelector('header').hidden = true; // what it says changes its height
        const main = document.querySelector('main');
        main.style.marginBlock = '1200px 2400px';
        ${more}
        window.read = 0;
        new MutationObserver((all) => { for (const { addedNodes } of all) window.read += addedNodes.length; })
          .observe(document.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
      })()`);
      await evaluate(REST);
      await evaluate(`(() => { const main = document.querySelector('main');
        ([${EDITOR}, main].find((node) => getComputedStyle(node).overflowY === 'auto'
          && node.scrollHeight > node.clientHeight + 1) ?? window)
          .scrollBy(0, ${CANVAS}.getBoundingClientRect().top - ${at}); })()`);
      return look();
    };
    /** The bar was out of sight, over `top` or under the window. The line is seen, and the page is as it was. */
    const seen = (/** @type {any} */ now, /** @type {any} */ was, /** @type {string} */ what, top = 0) => {
      t.diagnostic(`${what}: ${JSON.stringify(now)}`);
      ok(was.place + was.hold <= top || was.place >= height, `${what}: the bar is in sight ${JSON.stringify(was)}`);
      deepEqual([now.up, now.whole, now.over], [true, true, true], `${what}: ${JSON.stringify(now)}`);
      ok(Math.abs(now.y - was.y) <= 1 && Math.abs(now.canvas - was.canvas) <= 1,
        `${what}: nothing moves ${JSON.stringify([was, now])}`);
      equal(now.read, 1, `${what}: read out once`);
    };

    let was = await open();
    ok(was.place < 0 && was.canvas > 0, `the bar is above the window ${JSON.stringify(was)}`);
    await evaluate(say(WORDS));
    let now = await look();
    await shot('scrolled');
    seen(now, was, 'scrolled past the bar');
    ok(now.through, 'a press goes through it');
    // The author goes back to the bar: the line is in its place, which had its room all the time.
    await evaluate(`scrollBy(0, ${was.place} - 200)`);
    const back = await look();
    await shot('back');
    deepEqual([back.up, back.whole, back.words, back.read], [false, true, WORDS, 1], JSON.stringify(back));
    deepEqual([Math.round(back.canvas - back.place), back.hold], [Math.round(now.canvas - now.place), now.hold]);
    await evaluate(`scrollBy(0, 200 - ${was.place})`);
    seen(await look(), was, 'and away from it again');
    if (width < 600) {
      await view(height, width);
      now = await look();
      await shot('turned');
      ok(now.whole && now.over, `turned: ${JSON.stringify(now)}`);
    }

    equal(await evaluate(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`), true,
      'nothing is unsaved');

    // What a real step says.
    await open();
    await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'summary', set: { text: 'Another.' } }, 'Edited')`);
    was = await look();
    await evaluate(`(window.read = 0, ${EDITOR}.undo())`);
    now = await look();
    await shot('undo');
    seen(now, was, 'Undo');
    ok(/^Undid/.test(now.words), now.words);

    // The editor is lower than the window, as beside a panel that stands at the top of the app.
    was = await open(height + 700);
    ok(was.place > height, JSON.stringify(was));
    await evaluate(say(WORDS));
    seen(await look(), was, 'the editor is lower than the window');

    // A parent that moves what is fixed in it, and cuts it.
    was = await open(10, `Object.assign(main.style, { transform: 'translateX(0)', overflow: 'hidden' });`);
    await evaluate(say(WORDS));
    now = await look();
    await shot('parent');
    seen(now, was, 'in a parent with transform and overflow');

    // The app has a bar of its own, and doesn't say how high it is.
    was = await open(70, `const top = document.createElement('div');
      top.textContent = 'The app';
      top.style.cssText = 'position:sticky;top:0;z-index:9;block-size:64px;background:gold;color:black';
      document.body.prepend(top);`);
    await evaluate(say(WORDS));
    now = await look();
    await shot('app-bar');
    seen(now, was, 'under a bar of the app', 64);
    ok(now.top >= 64, `it begins at ${now.top}, and the app's bar ends at 64`);

    // The app is as high as the window: a plain header, which neither is fixed nor sticks, over a part that scrolls.
    // The room is in what scrolls: as padding on `main` it would make `main` itself higher than the window.
    was = await open(70, `${HEAD}
      Object.assign(document.body.style, { boxSizing: 'border-box', blockSize: '100vh', marginBlock: '0', padding: '0',
        display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', overflow: 'hidden' });
      Object.assign(main.style, { overflow: 'auto', margin: '0', padding: '0 16px', minWidth: '0' });
      main.firstElementChild.style.paddingBlock = '1200px 2400px';`);
    await evaluate(say(WORDS));
    now = await look();
    await shot('pane');
    const head = () => evaluate(`document.querySelector('#app-head').getBoundingClientRect().bottom`);
    seen(now, was, 'in a part of the app that scrolls', await head());
    ok(now.top >= await head(), `it begins at ${now.top}, and the app's header ends at ${await head()}`);

    // The same header over an editor that scrolls by itself, beside its panel.
    was = await open(70, `${HEAD}
      Object.assign(document.body.style, { marginBlock: '0', padding: '0' });
      main.style.margin = '0';
      Object.assign(${EDITOR}.style, { height: 'calc(100vh - 64px)', overflowY: 'auto' });
      ${CANVAS}.style.minBlockSize = '2400px';`);
    await evaluate(say(WORDS));
    now = await look();
    await shot('editor-scrolls');
    seen(now, was, 'in an editor that scrolls by itself', await head());
    ok(now.top >= await head(), `it begins at ${now.top}, and the app's header ends at ${await head()}`);

    // The author writes at the window's top.
    await open();
    const spot = await evaluate(`(() => { const r = document.querySelector('[data-block-id=summary] p')
      .getBoundingClientRect(); return { x: r.left + 20, y: r.top + 14 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...spot });
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
    }
    await until(() => evaluate(`!!document.querySelector('[data-slot=agility-text]')`), 'the text opens');
    await evaluate(REST);
    // The caret is in the first line.
    await evaluate(`(() => { const text = document.querySelector('[data-slot=agility-text]');
      text.setSelectionRange(0, 0); scrollBy(0, text.getBoundingClientRect().top - 12); window.read = 0; })()`);
    was = await look();
    ok(was.text[0] < 20, JSON.stringify(was));
    await evaluate(say(WORDS));
    now = await look();
    await shot('caret');
    seen(now, was, 'the caret at the top');
    ok(now.top > was.text[0] + 1.5 * size, `the line begins at ${now.top}, and the text at ${was.text[0]}`);
  });
}
