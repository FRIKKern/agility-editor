import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { MAX_HEIGHT, MIN_HEIGHT } from './mail-frame-height.js';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const REMOTE = 'https://images.example/height-probe.svg';
const LOCAL = '/height-probe.svg';
const INSECURE = 'http://localhost/height-probe.svg';
const PROBE = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"/>').toString('base64');
const WORDS = 'The trail closes at dusk, so bring a lamp, water and a map of the lower loop. ';
const heading = (text) => ({ id: 'h', type: 'heading', heading: text, level: 1 });
const words = (count) => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, type: 'paragraph',
  text: WORDS.repeat(3) }));
const figures = [REMOTE, LOCAL, INSECURE].map((src, i) => ({ id: `f${i}`, type: 'figure', alt: `Map ${i}`, src }));
/** @type {[name: string, blocks: (name: string) => object[]][]} */
const EMAILS = [
  ['short', (name) => [heading(name)]],
  ['long', (name) => [heading(name), ...words(24)]],
  ['images', (name) => [heading(name), ...figures, ...words(1)]],
];

test('the Email frame is as tall as its email, without a jump as the email changes', { skip, timeout: 240000 },
  async (t) => {
    const { evaluate, click, send, listen } = await openChrome(t, ['button', 'segmented-control']);
    const { frameTree: { frame: top } } = await send('Page.getFrameTree');
    /** @type {{ url: string, frameId: string }[]} */ const requests = [];
    const sessions = new Map();
    listen(async ({ method, params, sessionId }) => {
      if (method === 'Target.attachedToTarget') {
        sessions.set(params.targetInfo.targetId, params.sessionId);
        await send('Fetch.enable', { patterns: [{ urlPattern: '*height-probe*' }] }, params.sessionId);
        await send('Runtime.runIfWaitingForDebugger', {}, params.sessionId);
      }
      if (method !== 'Fetch.requestPaused') return;
      requests.push({ url: params.request.url, frameId: params.frameId });
      await send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, body: PROBE,
        responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }] }, sessionId);
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*height-probe*' }] });
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    /** Evaluate in the sandboxed frame's own document, from an isolated world DevTools makes there.
     * @param {string} expression */
    const inside = async (expression) => {
      const { targetInfos } = await send('Target.getTargets');
      const session = sessions.get(targetInfos.find(({ type }) => type === 'iframe')?.targetId);
      const { frameTree } = await send('Page.getFrameTree', {}, session);
      const frameId = session ? frameTree.frame.id : frameTree.childFrames?.[0]?.frame.id;
      if (!frameId) return null;
      const { executionContextId } = await send('Page.createIsolatedWorld', { frameId }, session);
      const { result } = await send('Runtime.evaluate', { contextId: executionContextId, returnByValue: true,
        expression }, session);
      return result.value;
    };
    await evaluate(`(async () => {
      const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
      await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
      window.panel = createMailPreviewPanel(document);
      document.querySelector('main').append(panel.element);
      window.q = (selector) => panel.element.querySelector(selector);
      window.frame = q('iframe');
      window.show = (name, blocks) => panel.sync({ section: { id: name, type: 'section', blocks } });
    })()`);
    // A first email gives the frame its document and process, so DevTools watches it before the emails under test.
    await evaluate(`show('warm', ${JSON.stringify([heading('Warm')])})`);
    for (let i = 0; i < 40 && !(await inside('document.body?.textContent'))?.includes('Warm'); i++) await wait(50);

    /** The frame's height and the email's, once the frame draws `name` with its images settled. @param {string} name */
    const look = async (name) => {
      for (let i = 0; i < 100; i++) {
        const drawn = await inside(`document.body?.textContent.includes(${JSON.stringify(name)})
          && [...document.images].every((image) => image.complete) && {
          email: document.documentElement.getBoundingClientRect().height,
          scrolls: document.documentElement.scrollHeight > innerHeight }`);
        if (drawn) {
          const frame = await evaluate(`[parseFloat(frame.style.height), frame.getBoundingClientRect().height,
            q('[data-slot=agility-mail-stage]').getBoundingClientRect().height]`);
          return { ...drawn, height: frame[0], drawnHeight: frame[1], stage: frame[2] };
        }
        await wait(50);
      }
      assert.fail(`the frame never drew ${name}`);
    };

    await t.test('blocked images ask the network for nothing; loaded, the copy loads what the frame may', async () => {
      await evaluate(`show('pics', ${JSON.stringify(EMAILS[2][1]('Pictures'))})`);
      await look('Pictures');
      assert.deepEqual(requests, []);
      await click('[aria-label="Load images"] [data-slot="button"]');
      const seen = await look('Pictures');
      assert.ok(Math.abs(seen.height - seen.email) <= 1 && !seen.scrolls, JSON.stringify(seen));
      const inFrame = () => requests.filter(({ frameId }) => frameId !== top.id);
      for (let i = 0; i < 40 && inFrame().length < 2; i++) await wait(50);
      const urls = (/** @type {boolean} */ fromTop) => [...new Set(requests.filter(({ frameId }) =>
        (frameId === top.id) === fromTop).map(({ url }) => url))].sort();
      const allowed = [new URL(LOCAL, (await send('Page.getFrameTree')).frameTree.frame.url).href, REMOTE];
      assert.deepEqual(urls(false), allowed, 'the frame');
      assert.deepEqual(urls(true), allowed, 'the hidden copy that measures it, never the insecure image');
    });

    // Each width meets both sheets and both schemes, once at each text size.
    const looks = [320, 390, 1440].flatMap((width) => [16, 32].flatMap((font) =>
      [['mobile', font > 16], ['desktop', font === 16]].map(([mode, dark]) => ({ width, font, mode, dark }))));
    await t.test('short, long and image emails at 320, 390 and 1440 px, 100 and 200 % text', async () => {
      let n = 0;
      for (const { width, font, mode, dark } of looks) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme',
          value: dark ? 'dark' : 'light' }] });
        await click(`ui-segmented-control-item[value="${mode}"]`);
        await click(`ui-segmented-control-item[value="${dark ? 'on' : 'off'}"]`);
        for (const [kind, blocks] of EMAILS) {
          const name = `${kind} ${++n}`;
          const at = `${name}: ${width} px, ${font * 100 / 16} % text, ${mode}, ${dark ? 'dark' : 'light'}`;
          await evaluate(`show(${JSON.stringify(name)}, ${JSON.stringify(blocks(name))})`);
          const seen = await look(name);
          const expected = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, seen.email));
          assert.ok(Math.abs(seen.height - expected) <= 1 && !seen.scrolls, `${at}: ${JSON.stringify(seen)}`);
          assert.ok(Math.abs(seen.drawnHeight - seen.stage) <= 0.5, `${at}: ${JSON.stringify(seen)}`);
        }
      }
      await send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } });
    });

    await t.test('typing that changes the email\'s height sizes the frame once, in the same task', async () => {
      const phone = { width: 390, height: 900, deviceScaleFactor: 1, mobile: false };
      await send('Emulation.setDeviceMetricsOverride', phone);
      for (const count of [2, 6, 1, 0]) {
        const name = `Typing ${count}`;
        const heights = await evaluate(`(async () => {
          const heights = [];
          const watch = new MutationObserver(() => heights.push(frame.style.height));
          watch.observe(frame, { attributeFilter: ['style', 'srcdoc'] });
          show(${JSON.stringify(name)}, ${JSON.stringify([heading(name), ...words(count)])});
          const now = frame.style.height;
          for (let i = 0; i < 30; i++) await new Promise((done) => requestAnimationFrame(done));
          watch.disconnect();
          return [now, ...new Set(heights)];
        })()`);
        const seen = await look(name);
        assert.deepEqual(heights, [`${seen.height}px`, `${seen.height}px`], `${name}: ${JSON.stringify(seen)}`);
        assert.ok(!seen.scrolls, `${name}: ${JSON.stringify(seen)}`);
      }
    });

    await t.test('an email past the maximum scrolls inside the frame; an empty one hides it', async () => {
      await evaluate(`show('huge', ${JSON.stringify([heading('Huge'), ...words(160)])})`);
      const seen = await look('Huge');
      assert.ok(seen.height === MAX_HEIGHT && seen.email > MAX_HEIGHT && seen.scrolls, JSON.stringify(seen));
      await evaluate(`show('empty', [])`);
      assert.deepEqual(await evaluate(`[q('[data-slot=agility-mail-stage]').hidden, frame.hasAttribute('srcdoc')]`),
        [true, false]);
    });
  });
