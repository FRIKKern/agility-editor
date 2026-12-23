import { deepEqual, equal } from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from '../../src/element/chrome-harness.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { saysWords, wordsOf } from './ax-said.mjs';
import { chooseOnly } from './choose-only.mjs';

const named = (role, name) => `[role="${role}"][aria-label=${JSON.stringify(name)}]`;
// A block, and a handle named from it, is found by its words (ax-said.mjs).
const said = (role, words) => ({ selector: `[role="${role}"][aria-label]`, words });
const group = (words) => said('group', words);
const HERO = group('Hero');
const FIGURE = group('Figure');
const CANVAS = '[data-slot="agility-canvas"]';
// Found by its frames' values, not its words; it must still have a name.
const has = (v) => `:has(> ui-segmented-control-item[value="${v}"])`;
const FRAME = `ui-segmented-control[role="radiogroup"]:not([aria-label=""])[aria-label]${has('wide')}${has('compact')}`;
const ITEM = `${FRAME} ui-segmented-control-item[role="radio"][data-slot="segmented-control-item"]`;
const EDIT = `ui-toolbar${named('toolbar', 'Edit')}`;
const button = (name) => `ui-button[aria-label="${name}"] [role="button"][data-slot="button"]`;
const UNDO = `${EDIT} ${button('Undo')}`, REDO = `${EDIT} ${button('Redo')}`;
const PAGE = createM1Page();
const DOC_ID = 'm1-page';
const ACTOR = 'copy-agent';

/** @typedef {{ op: 'patch-block', id: string, ifRev: string, patch: { heading: string } }} DraftOp */

/** @param {typeof PAGE} section @param {string} docId @param {string} [agentUndo] */
async function mount(section, docId, agentUndo) {
  const { document } = globalThis;
  /** @type {typeof import('../../src/core/session.js')} */
  const { createSession } = await import(String('/src/core/session.js'));
  const session = createSession({ _id: `drafts.${docId}`, _rev: '0', type: 'page', sections: [section] },
    { type: 'page', fields: [] });
  const editor = /** @type {import('../../src/element/bp-agility.js').BpAgility} */ (
    document.createElement('bp-agility'));
  editor.docId = docId;
  editor.section = section;
  const nextRev = () => String(Number(session.getSnapshot().rev) + 1);
  editor.accept = (ops, ifRev) => {
    const rev = nextRev();
    const result = session.applyUserOp(ops, { ifRev, rev });
    if (!result.ok) throw new Error(result.reason);
    return { rev };
  };
  document.querySelector('main').replaceChildren(editor);
  Object.assign(globalThis, { journey: { snapshot: session.getSnapshot, applyDocOp } });
  if (!agentUndo) return;

  /** @type {typeof import('../../src/chrome/button.js')} */
  const { createChromeButton } = await import(String('/src/chrome/button.js'));
  const undo = createChromeButton(document, 'Undo', () => {
    const result = session.undo({ ifRev: editor.rev, rev: nextRev() });
    if (!result.ok) throw new Error(result.reason);
    paint();
  });
  editor.querySelector(agentUndo).closest('ui-button').replaceWith(undo.host);
  function paint() {
    const { doc, rev, undo: steps } = session.getSnapshot();
    editor.section = doc.sections[0];
    editor.rev = rev;
    undo.setDisabled(steps.length === 0);
    undo.slot.title = steps.length ? `Undo ${steps[0].label}` : 'Undo';
  }
  /** @param {string} id @param {DraftOp} op @param {string} actor */
  function applyDocOp(id, op, actor) {
    const before = session.getSnapshot().doc;
    const rev = nextRev(), after = { ...structuredClone(before), _rev: rev };
    const block = after.sections[0].blocks.find(({ id }) => id === op.id);
    if (id !== before._id || op.op !== 'patch-block' || block?.type !== 'heading') throw new Error('invalid draft op');
    block.heading = op.patch.heading;
    const result = session.applyAgentEdit({ ifRev: op.ifRev, prevRev: op.ifRev, rev, actor,
      label: 'Heading edit', fields: ['heading'], before, after });
    if (result.ok) paint();
    return result;
  }
  paint();
}

const noChrome = !findChrome();
const journey = (name, run) => test(name, { skip: noChrome }, run);
const port = 25000 + (process.pid % 1500);
let pid;
/** @type {Awaited<ReturnType<typeof startServer>>} */ let server;
/** @type {Awaited<ReturnType<typeof openTab>>} */ let tab;

before(async (t) => {
  if (noChrome) return;
  if (await chromeUp(port)) throw new Error(`Chrome already on CDP port ${port}`);
  pid = await startChrome(port, { signal: t.signal });
  server = await startServer();
  tab = await openTab(port);
  await tab.send('Page.navigate', { url: server.url });
  await tab.evaluate(`Promise.all(['bp-agility', 'ui-button', 'ui-toolbar', 'ui-segmented-control']
    .map((tag) => customElements.whenDefined(tag)))`);
});

after(async () => {
  try {
    try { await tab?.close(); } finally { await server?.close(); }
  } finally {
    await stopOwnedChrome(port, pid);
  }
});

const openPage = (agent = false) => tab.evaluate(
  `(${mount})(...${JSON.stringify([PAGE, DOC_ID, agent ? UNDO : null])})`);

/** @param {string | { selector: string, words: string }} target @param {(node: HTMLElement) => unknown} inspect
 * @param {string} [name] */
const read = (target, inspect, name) => {
  const { selector, words } = typeof target === 'string' ? { selector: target, words: undefined } : target;
  return tab.evaluate(`(() => {
  const name = ${JSON.stringify(name)}, words = ${JSON.stringify(words)}, says = ${saysWords};
  const nodes = [...document.querySelectorAll(${JSON.stringify(selector)})]
    .filter((node) => name === undefined || node.textContent.trim() === name)
    .filter((node) => words === undefined || says(node.getAttribute('aria-label'), words));
  if (nodes.length !== 1) throw new Error('expected one ' + ${JSON.stringify(name ?? words ?? selector)});
  return (${inspect})(nodes[0]);
})()`);
};
const disabled = (selector) => read(selector, (node) => node.hasAttribute('data-disabled'));
const checked = (name) => read(ITEM, (node) => node.hasAttribute('data-checked'), name);
const selected = (selector) => read(selector, (node) => node.getAttribute('aria-selected'));
const grabbed = () => read(HERO, (node) => node.getAttribute('aria-grabbed'));
const assertArea = async (selector, expected) => deepEqual(await read(selector,
  (node) => globalThis.getComputedStyle(node).gridArea.split('/').map(Number)), expected, selector);
const snapshot = () => tab.evaluate('journey.snapshot()');
const assertDraft = async (section, rev) => {
  const { doc } = await snapshot();
  deepEqual(doc.sections, [section]);
  equal(doc._rev, rev);
};

const point = (selector, name) => read(selector, (node) => {
  const { left, top, width, height } = node.getBoundingClientRect();
  if (!width || !height) throw new Error('pointer target is hidden');
  const canvas = node.closest('[data-slot="agility-canvas"]');
  const css = canvas && globalThis.getComputedStyle(canvas);
  const pitch = css ? parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap) : 0;
  const y = canvas === node ? top + parseFloat(css.paddingTop) / 2 : top + height / 2;
  return { x: left + width / 2, y, pitch };
}, name);
const mouse = (type, { x, y, pitch }, tracks = 0) => tab.send('Input.dispatchMouseEvent', {
  type, x: x + pitch * tracks, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
});
const press = async (selector, name) => {
  const origin = await point(selector, name);
  await mouse('mousePressed', origin);
  return origin;
};
const click = async (selector, name) => mouse('mouseReleased', await press(selector, name));
const assertUnwritten = async () => {
  await assertDraft(PAGE, '0');
  equal(await disabled(UNDO), true);
};
const undoPage = async () => {
  equal(await disabled(UNDO), false);
  await click(UNDO);
  await assertDraft(PAGE, '2');
  equal(await disabled(UNDO), true);
};

const originalHero = PAGE.layout.frames.wide.places.h1.area;
const [top, left, bottom, right] = originalHero;
const moved = createM1Page();
const movedArea = moved.layout.frames.wide.places.h1.area = [top, left + 1, bottom, right + 1];
const assertHeroMove = async () => {
  equal(await selected(HERO), 'true');
  await assertArea(HERO, movedArea);
  await assertDraft(moved, '1');
  await undoPage();
};

journey('J01 clicks and moves Hero one column', async () => {
  await openPage();
  equal(await selected(HERO), 'false');
  await click(HERO);
  equal(saysWords(await read('[role="group"][aria-selected="true"]', (node) => node.ariaLabel), 'Hero'), true);
  await assertUnwritten();
  await chooseOnly(tab);
  const origin = await press(HERO);
  await mouse('mouseMoved', origin, 1);
  await mouse('mouseReleased', origin, 1);
  await assertHeroMove();
});

journey('J02 moves Hero with Space and tests Escape', async () => {
  await openPage();
  await click(CANVAS);
  await tab.key('Tab');
  equal(await read(HERO, (node) => node === node.ownerDocument.activeElement), true);
  equal(await selected(HERO), 'true');
  for (const end of ['Escape', 'Space']) {
    await tab.key(' ', 'Space');
    equal(await grabbed(), 'true');
    await tab.key('ArrowRight');
    equal(await grabbed(), 'true');
    await assertArea(HERO, movedArea);
    await assertUnwritten();
    await tab.key(end === 'Space' ? ' ' : end, end);
    equal(await grabbed(), null);
    if (end === 'Escape') {
      await assertArea(HERO, originalHero);
      await assertUnwritten();
    }
  }
  await assertHeroMove();
});

journey('J03 resizes Figure by two columns and undoes it', async () => {
  await openPage();
  await click(FIGURE);
  equal(await selected(FIGURE), 'true');
  const start = PAGE.layout.frames.wide.places.img.area;
  const resized = createM1Page();
  const finish = resized.layout.frames.wide.places.img.area = [start[0], start[1], start[2], start[3] + 2];
  const origin = await press(said('slider', 'Figure width'));
  for (const tracks of [0.5, 1, 1.5, 2]) await mouse('mouseMoved', origin, tracks);
  await assertUnwritten();
  await mouse('mouseReleased', origin, 2);
  await assertArea(FIGURE, finish);
  await assertDraft(resized, '1');
  await undoPage();
  await assertArea(FIGURE, start);
  equal(await disabled(REDO), false);
  await click(REDO);
  await assertArea(FIGURE, finish);
  await assertDraft(resized, '3');
  equal(await disabled(REDO), true);
});

journey('J04 switches to Compact and back without writing', async () => {
  await openPage();
  equal(await checked('Wide'), true);
  for (const [label, frame, cols] of [['Compact', 'compact', 8], ['Wide', 'wide', 24]]) {
    await click(ITEM, label);
    equal(await checked('Wide'), frame === 'wide');
    equal(await checked('Compact'), frame === 'compact');
    equal(await read(CANVAS, (node) => globalThis.getComputedStyle(node).gridTemplateColumns.split(/\s+/).length),
      cols);
    for (const block of PAGE.blocks) {
      await assertArea(group(wordsOf(block)), PAGE.layout.frames[frame].places[block.id].area);
    }
    await assertUnwritten();
  }
});

journey('A01 checks chrome and undoes a fenced draft edit', async () => {
  await openPage(true);
  await click(ITEM, 'Compact');
  equal(await checked('Compact'), true);
  equal(await disabled(button('Publish request')), true);
  const assertHeading = async (name) => {
    const { nodes } = await tab.send('Accessibility.getFullAXTree');
    deepEqual(nodes.filter((node) => node.role?.value === 'heading').map((node) => node.name?.value), [name]);
  };
  const edit = (ifRev) => {
    const op = { op: 'patch-block', id: 'h1', ifRev, patch: { heading: 'Hello' } };
    return tab.evaluate(`journey.applyDocOp('drafts.${DOC_ID}', ${JSON.stringify(op)}, '${ACTOR}')`);
  };
  await assertHeading('Welcome');
  deepEqual(await edit('stale'), { ok: false, reason: 'stale-revision' });
  await assertUnwritten();
  deepEqual(await edit('0'), { ok: true });
  await assertHeading('Hello');
  deepEqual((await snapshot()).undo.map(({ actor, label }) => ({ actor, label })),
    [{ actor: ACTOR, label: ACTOR }]);
  equal(await read(UNDO, (node) => node.title), `Undo ${ACTOR}`);
  await undoPage();
  await assertHeading('Welcome');
  deepEqual((await snapshot()).undo, []);
  equal(await checked('Compact'), true);
});
