import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { FRAME_HEIGHT, mailFrameCsp, mailFrameDoc } from './mail-frame.js';
import { inspectSection } from './mail-preview-view.js';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const REMOTE = 'https://images.example/frame-probe.svg';
const LOCAL = '/frame-probe.svg';
const INSECURE = 'http://localhost/frame-probe-insecure.svg';
const AWAY = 'https://away.example/leave';
const section = {
  id: 'news', type: 'section', layout: { mode: 'place' },
  blocks: [
    { id: 'h', type: 'heading', heading: 'Trail news', level: 1 },
    { id: 'go', type: 'action', label: 'Read the guide', href: AWAY },
    { id: 'far', type: 'figure', alt: 'A remote map', src: REMOTE },
    { id: 'near', type: 'figure', alt: 'A local map', src: LOCAL },
    { id: 'http', type: 'figure', alt: 'An HTTP map', src: INSECURE },
    { id: 'c', type: 'callout', title: 'Note', text: 'Bring water.' },
  ],
};
const PIXEL = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>').toString('base64');

test('the frame document is the checked mail HTML, untouched, under a fixed head', () => {
  const html = inspectSection(section, undefined, section.blocks).html;
  const doc = mailFrameDoc(html);
  const [head, tail] = doc.split(html);
  assert.equal(doc, head + html + tail, 'the mail HTML appears once, whole');
  assert.equal(tail, '</body></html>');
  assert.ok(/<body style="[^"<>]*">$/.test(head) && !/<script|<style/.test(head), head);
  assert.ok(head.includes(`<meta http-equiv="Content-Security-Policy" content="${mailFrameCsp('')}">`));
  assert.equal(mailFrameCsp(''),
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'");
  assert.equal(mailFrameCsp('https:'),
    "default-src 'none'; style-src 'unsafe-inline'; img-src https:; base-uri 'none'; form-action 'none'");
  assert.ok(head.includes('<meta name="referrer" content="no-referrer">') && head.includes('<base target="_blank">'));
  assert.ok(head.includes('<meta name="color-scheme" content="light">'));
  assert.ok(mailFrameDoc(html, { dark: true }).includes('<meta name="color-scheme" content="dark">'));
});

test('the Email preview frame loads nothing until asked, and its links lead nowhere', { skip, timeout: 60000 },
  async (t) => {
    const { evaluate, click, send, listen } = await openChrome(t, ['button', 'segmented-control']);
    const { html } = inspectSection(section, undefined, section.blocks);
    await evaluate(`(async () => {
      const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
      await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
      window.panel = createMailPreviewPanel(document);
      document.querySelector('main').append(panel.element);
      window.q = (selector) => panel.element.querySelector(selector);
      window.frame = q('iframe');
    })()`);

    // Every request the page or any frame makes, wherever it runs (a sandboxed frame may get its own process).
    const { frameTree: { frame: top } } = await send('Page.getFrameTree');
    /** @type {{ url: string, frameId: string }[]} */ const requests = [];
    /** @type {string | undefined} */ let frameSession;
    /** @type {(value?: unknown) => void} */ let intercepting = () => {};
    const watched = new Promise((done) => { intercepting = done; });
    listen(async ({ method, params, sessionId }) => {
      if (method === 'Target.attachedToTarget') {
        await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, params.sessionId);
        await send('Runtime.runIfWaitingForDebugger', {}, params.sessionId);
        if (params.targetInfo.type === 'iframe') frameSession = params.sessionId;
        intercepting();
      }
      if (method !== 'Fetch.requestPaused') return;
      requests.push({ url: params.request.url, frameId: params.frameId });
      if (/frame-probe/.test(params.request.url)) {
        await send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, body: PIXEL,
          responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }] }, sessionId);
      } else await send('Fetch.continueRequest', { requestId: params.requestId }, sessionId);
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    const fromFrame = () => requests.filter(({ frameId, url }) => frameId !== top.id || /frame-probe|away/.test(url));
    // The frame's own document: in its own process (its own target, as Chrome isolates sandboxed frames), or in ours.
    const frameUrls = async () => {
      const { targetInfos } = await send('Target.getTargets');
      const { frameTree } = await send('Page.getFrameTree');
      return [...targetInfos.filter(({ type, parentFrameId }) => type === 'iframe' && parentFrameId === top.id),
        ...(frameTree.childFrames ?? []).map(({ frame }) => frame)].map(({ url }) => url);
    };
    const settle = async () => {
      await wait(400);
      for (let i = 0; i < 40 && !(await frameUrls()).length; i++) await wait(50);
    };

    // A first email with no images gives the frame its document (and its process, if it gets one), so interception
    // is on in that frame before the email under test arrives. Without it, the first loads would go unseen.
    const plain = { ...section, blocks: section.blocks.slice(0, 1) };
    await evaluate(`panel.sync(${JSON.stringify({ section: plain })})`);
    await settle();
    const isolated = (await send('Target.getTargets')).targetInfos.some(({ type }) => type === 'iframe');
    if (isolated) await watched;
    await evaluate(`panel.sync(${JSON.stringify({ section })})`);
    await settle();
    const attributes = await evaluate(`[...frame.attributes].map(({ name, value }) => [name, name === 'srcdoc'
      ? value === ${JSON.stringify(mailFrameDoc(html))} : value]).filter(([name]) => name !== 'style')`);
    assert.deepEqual(attributes, [['sandbox', ''], ['referrerpolicy', 'no-referrer'],
      ['title', 'Desktop email (600 px)'], ['srcdoc', true]]);
    assert.deepEqual(await frameUrls(), ['about:srcdoc']);
    assert.deepEqual(fromFrame(), [], 'blocked images: the frame asks the network for nothing');
    assert.deepEqual(await evaluate(`[q('[data-slot=agility-mail-images]').hidden,
      q('[data-slot=agility-mail-images] p').textContent, q('[aria-label="Load images"] span').ariaPressed]`),
    [false, 'Images are not loaded, as most mail apps do until you allow them.', 'false']);

    // A link, by keyboard and by pointer: the sandbox refuses the new window, so the editor and the frame stay put.
    const inFrame = (method, params) => send(method, params, frameSession);
    const { root } = await inFrame('DOM.getDocument', { depth: -1, pierce: true });
    const find = (node, tag) => node.localName === tag ? node
      : [...(node.children ?? []), ...(node.contentDocument ? [node.contentDocument] : [])]
        .reduce((found, child) => found ?? find(child, tag), undefined);
    const link = find(root, 'a');
    assert.equal(link?.attributes[link.attributes.indexOf('href') + 1], AWAY);
    const { targetInfos: before } = await send('Target.getTargets');
    await inFrame('DOM.focus', { backendNodeId: link.backendNodeId });
    assert.equal(await evaluate('document.activeElement === frame'), true, 'focus is on the link inside the frame');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
    const { quads: [quad] } = await inFrame('DOM.getContentQuads', { backendNodeId: link.backendNodeId });
    const [x, y] = [Math.round((quad[0] + quad[4]) / 2), Math.round((quad[1] + quad[5]) / 2)];
    const hit = await inFrame('DOM.getNodeForLocation', { x, y });
    assert.equal(hit.backendNodeId, link.backendNodeId, 'the pointer lands on the link');
    // A frame in its own process counts from its own corner; at Desktop in a wide panel it is drawn at full size.
    const corner = frameSession ? await evaluate('[frame.getBoundingClientRect().x, frame.getBoundingClientRect().y]')
      : [0, 0];
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent',
        { type, x: corner[0] + x, y: corner[1] + y, button: 'left', clickCount: 1 });
    }
    await settle();
    const { targetInfos: after } = await send('Target.getTargets');
    const pages = (targets) => targets.filter(({ type }) => type === 'page').length;
    assert.equal(pages(after), pages(before), 'no new window');
    assert.deepEqual([await evaluate('location.href'), await frameUrls()], [top.url, ['about:srcdoc']]);
    assert.deepEqual(fromFrame(), [], 'following a link sends nothing');

    // Asked, the frame loads the HTTPS and same-origin images. The distinct HTTP origin stays blocked.
    assert.ok(html.includes(`src="${INSECURE}"`));
    await click('[aria-label="Load images"] [data-slot="button"]');
    await settle();
    for (let i = 0; i < 40 && fromFrame().length < 2; i++) await wait(50);
    assert.deepEqual(fromFrame().map(({ url }) => url).sort(), [new URL(LOCAL, top.url).href, REMOTE]);
    assert.equal(await evaluate(`q('[aria-label="Load images"] span').ariaPressed`), 'true');

    // Dark-mode checks draw the frame dark; Mobile lays it out at 375 px; a narrow panel scales it, never scrolls.
    await click('ui-segmented-control-item[value="on"]');
    await click('ui-segmented-control-item[value="mobile"]');
    assert.deepEqual(await evaluate(`[frame.title, frame.srcdoc.includes('content="dark"'), frame.style.width]`),
      ['Mobile email (375 px), dark', true, '375px']);
    await evaluate(`document.querySelector('main').style.maxWidth = '250px'`);
    await settle();
    const fit = await evaluate(`(() => {
      const stage = q('[data-slot=agility-mail-stage]');
      const box = frame.getBoundingClientRect(), room = stage.getBoundingClientRect();
      return { scaled: frame.style.transform.startsWith('scale(0.'), fits: box.width <= room.width + 0.5,
        tall: Math.abs(box.height - stage.clientHeight) <= 1 && box.height < ${FRAME_HEIGHT},
        page: document.documentElement.scrollWidth <= document.documentElement.clientWidth };
    })()`);
    assert.deepEqual(fit, { scaled: true, fits: true, tall: true, page: true });

    // A refused email shows no frame: the status and its rows say why.
    await evaluate(`panel.sync(${JSON.stringify({ section: { ...section, blocks: [{ id: 'w', type: 'widget' }] } })})`);
    assert.deepEqual(await evaluate(`[q('[data-slot=agility-mail-stage]').hidden, frame.hasAttribute('srcdoc'),
      q('[role=status]').textContent, q('[data-slot=agility-mail-findings]').textContent.length > 0]`),
    [true, false, 'Email preview unavailable. Fix the issues below.', true]);
  });
