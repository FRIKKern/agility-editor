import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { mailFrameCsp, mailFrameDoc } from './mail-frame.js';
import { inspectSection } from './mail-preview-view.js';

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const REMOTE = 'https://images.example/frame-probe.svg';
const LOCAL = '/frame-probe.svg';
const INSECURE = 'http://localhost/frame-probe-insecure.svg';
const AWAY = 'https://away.example/leave';
const section = {
  id: 'news', type: 'section', layout: { mode: 'place' },
  blocks: [
    { id: 'h', type: 'heading', heading: 'Trail news', level: 1, anchor: 'news&maps' },
    { id: 'go', type: 'action', label: 'Read the guide', href: AWAY },
    { id: 'far', type: 'figure', alt: 'A remote map', src: REMOTE },
    { id: 'near', type: 'figure', alt: 'A local map', src: LOCAL },
    { id: 'http', type: 'figure', alt: 'An HTTP map', src: INSECURE },
    { id: 'c', type: 'callout', title: 'Note', text: 'Bring water.' },
  ],
};
const PIXEL = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>').toString('base64');

test('mail without fragment links is framed untouched under a fixed head', () => {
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

test('the Email frame loads only allowed images and follows only links within the email', { skip, timeout: 95000 },
  async (t) => {
    const { evaluate, click, send, listen } = await openChrome(t, ['button', 'segmented-control']);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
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

    for (const markup of ["<a href=/notes?title=it's>Notes</a>", '<svg><a href="#notes">Notes</a></svg>']) {
      const refused = mailFrameDoc(html.replace(/<a [^>]+>Read the guide<\/a>/, markup));
      assert.equal(refused, '');
      await evaluate(`new Promise((done) => {
        frame.addEventListener('load', () => done(true), { once: true });
        frame.srcdoc = ${JSON.stringify(refused)};
      })`);
      assert.deepEqual(await frameUrls(), ['about:srcdoc']);
    }
    assert.deepEqual(fromFrame(), [], 'refused markup sends no request');
    await evaluate(`panel.sync(${JSON.stringify({ section })})`);
    await settle();
    const inFrame = (method, params) => send(method, params, frameSession);
    const { root } = await inFrame('DOM.getDocument', { depth: -1, pierce: true });
    const find = (node, matches) => matches(node) ? node
      : [...(node.children ?? []), ...(node.contentDocument ? [node.contentDocument] : [])]
        .reduce((found, child) => found ?? find(child, matches), undefined);
    const link = find(root, (node) => node.localName === 'a');
    assert.equal(link?.attributes[link.attributes.indexOf('href') + 1], AWAY);
    assert.equal(link.attributes.includes('target'), false);
    const { targetInfos: before } = await send('Target.getTargets');
    const follow = async (node) => {
      await inFrame('DOM.focus', { backendNodeId: node.backendNodeId });
      assert.equal(await evaluate('document.activeElement === frame'), true);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r' });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
    };
    await follow(link);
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

    const filler = Array.from({ length: 28 }, (_, i) => ({ id: `p${i}`, type: 'paragraph', text: 'Trail notes.' }));
    const back = { id: 'back', type: 'action', label: 'Back to the top', href: '#news&maps' };
    const anchored = { ...plain, blocks: [...plain.blocks, ...filler, back] };
    await evaluate(`panel.sync(${JSON.stringify({ section: anchored })})`);
    await settle();
    const { root: longMail } = await inFrame('DOM.getDocument', { depth: -1, pierce: true });
    const jump = find(longMail, (node) => node.localName === 'a');
    const heading = find(longMail, (node) => node.localName === 'h1');
    const headingY = async () =>
      (await inFrame('DOM.getBoxModel', { backendNodeId: heading.backendNodeId })).model.border[1];
    const topY = await headingY();
    await inFrame('DOM.scrollIntoViewIfNeeded', { backendNodeId: jump.backendNodeId });
    assert.ok(await headingY() < topY - 100, 'the link starts below the frame fold');
    await follow(jump);
    await settle();
    assert.ok(Math.abs(await headingY() - topY) < 30, 'the link scrolls back to the heading');
    assert.deepEqual(fromFrame(), [], 'the jump sends no request');
    assert.equal(await evaluate('location.href'), top.url);
    await evaluate(`panel.sync(${JSON.stringify({ section })})`);
    await settle();

    // Asked, the frame loads the HTTPS and same-origin images. The distinct HTTP origin stays blocked.
    assert.ok(html.includes(`src="${INSECURE}"`));
    await click('[aria-label="Load images"] [data-slot="button"]');
    await settle();
    const own = () => requests.filter(({ frameId }) => frameId !== top.id).map(({ url }) => url).sort();
    for (let i = 0; i < 40 && own().length < 2; i++) await wait(50);
    assert.deepEqual(own(), [new URL(LOCAL, top.url).href, REMOTE]);
    assert.equal(await evaluate(`q('[aria-label="Load images"] span').ariaPressed`), 'true');

    const invalid = { ...section, blocks: [{ id: 'h', type: 'heading', heading: 'Hi', level: 9 }] };
    await evaluate(`panel.sync(${JSON.stringify({ section: invalid })})`);
    assert.deepEqual(await evaluate(`[q('[data-slot=agility-mail-stage]').hidden, frame.hasAttribute('srcdoc'),
      q('[role=status]').textContent, q('[data-slot=agility-mail-findings]').textContent.length > 0]`),
    [true, false, 'Email preview unavailable. Fix the issues below.', true]);
  });
