// J04 and A01 on the served page. Drive the original BarkUI controls and the document HTTP contract only.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { saveEvidence } from '../test-support/journey-tab.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, freePort, startTestChrome } from './lib/chrome.mjs';

const screen = 'ui-segmented-control[role=radiogroup][aria-label="Screen size"]';
const radio = (frame) => `${screen} ui-segmented-control-item[role=radio][value="${frame}"]`;
const canvas = '[role=group][aria-label="Canvas"]';
const button = (name) => `ui-button[aria-label="${name}"] [role=button][data-slot=button]`;
const undo = `ui-toolbar[role=toolbar][aria-label=Edit] ${button('Undo')}`;
const history = 'ol[aria-label="Edit history"]';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const chrome = { timeout: 60000, skip: !findChrome() };
const page = createM1Page();

async function open(t, agent = undefined, width = 1920, scheme = 'light') {
  const server = await startDevServer(0, undefined, undefined, agent);
  let tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await server.close(); }
  });
  const draft = new URL('/api/draft', server.url);
  const seed = await fetch(draft, { method: 'PUT', body: JSON.stringify({ section: page }) });
  equal(seed.status, 200);
  const start = await seed.json();
  const port = await freePort();
  ok(await startTestChrome(t, port));
  tab = await openTab(port);
  const { send, evaluate } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => evaluate(`document.readyState === 'complete' && ${query(canvas)}?.innerText.includes('Welcome')
    && ${query(undo)}?.hasAttribute('data-disabled') && !document.querySelector('bp-agility[data-readonly]')`), 'M1');
  await evaluate('document.fonts.ready.then(() => true)');
  const { nodes } = await send('Accessibility.getFullAXTree');
  for (const [role, name] of [['radiogroup', 'Screen size'], ['radio', 'Wide'], ['radio', 'Compact'],
    // In little room the next step stands alone, and that is Check page.
    ['toolbar', 'Edit'], ['button', 'Undo'], ['button', width < 1000 ? 'Check page' : 'Publish request']]) {
    equal(nodes.filter((n) => !n.ignored && n.role?.value === role && n.name?.value === name).length, 1, name);
  }
  return { ...tab, start, read: () => fetch(draft).then((res) => res.json()), url: server.url };
}

async function checkFrame({ evaluate }, frame) {
  const { cols, places } = page.layout.frames[frame];
  const view = await evaluate(`(() => {
    const grid = ${query(canvas)};
    const items = [...${query(screen)}.querySelectorAll('ui-segmented-control-item[role=radio]')];
    const blocks = [...grid.querySelectorAll('[role=group][aria-selected]')];
    return {
      visible: items.every(node => node.checkVisibility() && node.getBoundingClientRect().width > 0),
      checked: items.filter(node => node.hasAttribute('data-checked')).map(node => node.textContent.trim()),
      frame: grid.dataset.frame, cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      areas: Object.fromEntries(blocks.map(b =>
        [b.dataset.blockId, getComputedStyle(b).gridArea.split('/').map(Number)]))
    };
  })()`);
  deepEqual(view, { visible: true, checked: [frame === 'wide' ? 'Wide' : 'Compact'], frame, cols,
    areas: Object.fromEntries(Object.entries(places).map(([id, place]) => [id, place.area])) });
}

test('J04: Screen size switches all four places without a save or Undo step', chrome, async (t) => {
  const tab = await open(t);
  await checkFrame(tab, 'wide');
  for (const frame of ['compact', 'wide']) {
    await tab.click(radio(frame));
    await checkFrame(tab, frame);
    equal(await tab.evaluate(`${query(undo)}.hasAttribute('data-disabled')`), true);
    equal(await tab.evaluate(`${query(history)}.children.length`), 0);
    deepEqual(await tab.read(), tab.start);
  }
});

test('A01: a named draft patch reaches the canvas and keyboard Undo restores it', chrome, async (t) => {
  const agent = { name: 'copy-agent', token: randomUUID() };
  const tab = await open(t, agent);
  const { click, evaluate, read, start } = tab;
  const id = 'drafts.m1-page';
  const doc = new URL(`/v1/data/doc/verification/page/${id}`, tab.url);
  const headers = { authorization: `Bearer ${agent.token}`, 'content-type': 'application/json' };
  async function get() {
    const response = await fetch(doc, { headers });
    equal(response.status, 200);
    return (await response.json()).result;
  }
  const write = (ifRev, heading, auth = headers) => fetch(`${doc}/ops`, {
    method: 'POST', headers: auth, body: JSON.stringify({ ifRev, actor: 'ignored',
      op: { op: 'patch-block', id: 'h1', patch: { heading } } }),
  });
  const heading = (text) => until(() => evaluate(`${query(canvas)}.querySelector('h1')?.innerText === '${text}'`),
    `canvas heading ${text}`);
  const rows = () => evaluate(`[...${query(history)}.children].map(row => row.textContent)`);
  await checkFrame(tab, 'wide');
  await click(radio('compact'));
  await checkFrame(tab, 'compact');
  const held = `${query(button('Publish request'))}.hasAttribute('data-disabled')`;
  equal(await evaluate(held), true);
  await heading('Welcome');
  const before = await get();
  equal(before._id, id);
  equal(before._draft, true);
  equal(before._rev, start.rev);
  deepEqual(before.sections, [page]);
  equal((await write(before._rev, 'Hello', { ...headers, authorization: 'Bearer unknown' })).status, 401);
  equal((await write(undefined, 'Hello')).status, 400);
  equal((await write(before._rev, '')).status, 422);
  deepEqual(await read(), start);
  const accepted = await write(before._rev, 'Hello');
  equal(accepted.status, 200);
  const { result } = await accepted.json();
  equal(result.written_doc_id, id);
  equal(result.rev, String(Number(start.rev) + 1));
  await heading('Hello');
  const stale = await write(before._rev, 'Stale');
  equal(stale.status, 412);
  equal((await stale.json()).error.details.actual, result.rev);
  const changed = await read();
  equal(changed.rev, result.rev);
  equal(changed.section.blocks[0].heading, 'Hello');
  equal(await evaluate(`${query(undo)}.hasAttribute('data-disabled')`), false);
  equal(await evaluate(`${query(undo)}.title`), 'Undo: copy-agent');
  deepEqual(await rows(), ['copy-agent · Agent copy-agent · Current revision']);
  await tab.chooseBlock(`${canvas} [role=group][aria-label="Heading: Hero"]`);
  ok(await evaluate(`${query(canvas)}.contains(document.activeElement)`));
  await keyboard(tab).press('z', process.platform === 'darwin' ? 4 : 2);
  await heading('Welcome');
  await until(async () => (await read()).rev !== result.rev, 'persisted Undo');
  const restored = await get();
  deepEqual(restored, { ...before, _rev: String(Number(result.rev) + 1), _updatedAt: restored._updatedAt });
  await until(() => evaluate(`${query(undo)}.hasAttribute('data-disabled')
    && !document.querySelector('bp-agility[data-readonly]')`), 'no remaining Undo');
  deepEqual(await rows(), ['copy-agent · Agent copy-agent · Undone', 'Before your edits · Current revision']);
  await checkFrame(tab, 'compact');
  equal(await evaluate(held), true);
  equal((await write(result.rev, 'Stale')).status, 412);
  deepEqual(await get(), restored);
});

for (const scheme of ['light', 'dark']) {
  test(`Screen size at 390 px in ${scheme} keeps keyboard focus and fits the page`, chrome, async (t) => {
    const tab = await open(t, undefined, 390, scheme);
    const { evaluate } = tab;
    const { press } = keyboard(tab);
    await checkFrame(tab, 'compact');
    const focused = (frame) => evaluate(`document.activeElement.matches('${radio(frame)}:focus-visible')`);
    for (let i = 0; i < 25 && !await focused('compact'); i++) await press('Tab');
    ok(await focused('compact'));
    await press('ArrowLeft');
    await checkFrame(tab, 'wide');
    ok(await focused('wide'));
    await press('ArrowRight');
    await checkFrame(tab, 'compact');
    ok(await focused('compact'));
    equal(await evaluate('document.documentElement.scrollWidth'), 390);
    await saveEvidence(tab, `screen-size-390-${scheme}`);
  });
}

const scheme = 'light';

test('Core and local saves share one fence. A no-op and a losing writer add no revision', async (t) => {
  const token = randomUUID();
  const server = await startDevServer(0, undefined, undefined, { name: 'writer', token });
  t.after(() => server.close());
  const ops = new URL('/v1/data/doc/verification/page/drafts.m1-page/ops', server.url);
  const draft = new URL('/api/draft', server.url);
  const read = async () => (await fetch(draft)).json();
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const edit = (ifRev, heading) => fetch(ops, {
    method: 'POST', headers, body: JSON.stringify({ op: { op: 'patch-block', id: 'h1', patch: { heading } }, ifRev }),
  });
  const start = await read();
  equal((await (await edit(start.rev, 'Welcome')).json()).result.no_op, true);
  deepEqual(await read(), start);
  const writes = await Promise.all(['First', 'Second'].map((text) => edit(start.rev, text)));
  deepEqual(writes.map((r) => r.status).sort(), [200, 412]);
  const changed = await read();
  equal(changed.rev, '2');
  equal(changed.section.blocks[0].heading, writes[0].ok ? 'First' : 'Second');
  const save = (rev) => fetch(draft, { method: 'PUT', body: JSON.stringify({ ...start, rev }) });
  equal((await save(start.rev)).status, 409);
  deepEqual(await read(), changed);
  equal((await save(changed.rev)).status, 200);
  equal((await edit(changed.rev, 'Stale')).status, 412);
  // The first page is stored again, but it is no longer `fresh`: that is a page nobody has saved to yet.
  const { fresh, ...back } = start;
  equal(fresh, true);
  deepEqual(await read(), { ...back, rev: '3' });
});
