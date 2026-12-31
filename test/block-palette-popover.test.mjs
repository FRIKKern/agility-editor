// "+ Block" in the standalone editor, in headless Chrome against the dev server: the palette opens as a BarkUI popover
// under its trigger (never as a panel row under the canvas), fits a 375px page, puts focus in its filter, and closes
// on Escape (focus back on the trigger, or the caret back in the text that was open), on a press outside, and after an
// insert (focus on the new block).
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../scripts/lib/chrome.mjs';
import { freePort, pressInView } from '../test-support/chrome-env.mjs';

const POPOVER = 'ui-popover[data-slot=agility-block-popover]:defined';
const TRIGGER = `${POPOVER} ui-popover-trigger:defined button`;
const CONTENT = `${POPOVER} ui-popover-content:defined`;
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';
/** @type {Awaited<ReturnType<typeof startDevServer>>} */ let server;
/** @type {Awaited<ReturnType<typeof openTab>>} */ let tab;
let port, pid;

async function until(read, matches, what) {
  const end = Date.now() + 30000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (matches(value)) return value;
    if (Date.now() >= end) fail(`${what}: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

before(async (t) => {
  if (skip) return;
  server = await startDevServer(0);
  port = await freePort();
  equal(await chromeUp(port), false);
  pid = await startChrome(port, { signal: t.signal });
  tab = await openTab(port, { timeoutMs: 60000 });
  await tab.send('Page.enable');
});

after(async () => {
  try { await tab?.close(); } finally {
    try { await stopOwnedChrome(port, pid); } finally { await server?.close(); }
  }
});

/** Loads the reset draft at `width` and waits for a pointer click to have a stable target. */
async function load(width, height = 900) {
  const reset = await fetch(new URL('/api/reset', server.url), { method: 'POST' });
  ok(reset.ok, `could not reset the draft (HTTP ${reset.status})`);
  const { rev } = await reset.json();
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const { errorText } = await tab.send('Page.navigate', { url: server.url });
  equal(errorText, undefined);
  // CDP samples the trigger's coordinates before dispatching the click. The nav can still move as it lays out.
  let previousBounds;
  await until(() => tab.evaluate(`(() => {
    const editor = document.querySelector('bp-agility');
    const trigger = document.querySelector(${JSON.stringify(TRIGGER)});
    const parity = document.querySelector('[data-slot=agility-surface-parity]');
    const status = parity?.querySelector('[data-surface=tui]')?.dataset.parity;
    if (document.readyState !== 'complete' || innerWidth !== ${width}
      || editor?.rev !== ${JSON.stringify(rev)} || editor.readOnly
      || document.fonts.status !== 'loaded' || !status || status === 'unchecked' || parity.hasAttribute('aria-busy')
      || !trigger?.hasAttribute('aria-expanded') || !document.querySelector(${JSON.stringify(CONTENT)})) return null;
    const { x, y, width, height } = trigger.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return { bounds: [x, y, width, height], clickable: width > 0 && height > 0 && trigger.contains(hit) };
  })()`), (sample) => {
    const bounds = sample?.clickable ? sample.bounds.join(',') : undefined;
    const stable = bounds !== undefined && bounds === previousBounds;
    previousBounds = bounds;
    return stable;
  }, 'the editor and palette trigger did not become ready');
}

const state = () => tab.evaluate(`(() => {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  };
  const trigger = document.querySelector(${JSON.stringify(TRIGGER)});
  const content = document.querySelector(${JSON.stringify(CONTENT)});
  const active = document.activeElement;
  return {
    open: document.querySelector(${JSON.stringify(POPOVER)}).open === true,
    expanded: trigger.getAttribute('aria-expanded'),
    trigger: box(trigger), content: box(content), inDetails: !!content.closest('.details'),
    pageWidth: document.documentElement.scrollWidth, viewWidth: innerWidth,
    focus: active === trigger ? 'trigger' : active?.matches('input[type=search]') && content.contains(active) ? 'filter'
      : active?.getAttribute('data-block-id') ?? active?.localName,
    title: content.querySelector('ui-popover-title')?.textContent,
    heading: content.querySelector('ui-popover-title')?.getAttribute('role'),
    bullets: getComputedStyle(content.querySelector('ul')).listStyleType,
  };
})()`);

/** The "+ Block" trigger's and Check page's drawn height, type and inline padding. */
const sizes = () => tab.evaluate(`(() => {
  const look = (el) => {
    const { height } = el.getBoundingClientRect();
    const { fontSize, fontWeight, lineHeight, paddingInlineStart } = getComputedStyle(el);
    return [height, fontSize, fontWeight, lineHeight, paddingInlineStart].join(' ');
  };
  return { trigger: look(document.querySelector(${JSON.stringify(TRIGGER)})),
    check: look(document.querySelector('#check [data-slot=button]')) };
})()`);

/** The open popover content as Chrome's accessibility tree exposes it: its role, name and where the name comes from. */
async function namedPopups() {
  await tab.send('Accessibility.enable');
  const { node } = await tab.send('DOM.describeNode', {
    objectId: (await tab.send('Runtime.evaluate', {
      expression: `document.querySelector(${JSON.stringify(CONTENT)})`,
    })).result.objectId,
  });
  const { nodes } = await tab.send('Accessibility.getPartialAXTree', {
    backendNodeId: node.backendNodeId, fetchRelatives: false,
  });
  return nodes.filter((n) => !n.ignored).map((n) => ({
    role: n.role?.value, name: n.name?.value,
    labelledBy: (n.name?.sources ?? []).some((source) => source.attribute === 'aria-labelledby' && source.value),
  }));
}

async function openPalette() {
  await tab.click(TRIGGER);
  return until(state, (s) => s?.open && s.expanded === 'true' && s.focus === 'filter',
    'the palette did not open with focus in its filter');
}

for (const width of [375, 1280]) {
  test(`at ${width}px the palette opens under its trigger and fits the page`, { skip }, async () => {
    await load(width);
    const closed = await state();
    equal(closed.open, false);
    equal(closed.expanded, 'false');
    const s = await openPalette();
    equal(s.expanded, 'true');
    equal(s.inDetails, false, 'not a panel in the row under the canvas');
    ok(s.content.t >= s.trigger.b && s.content.t - s.trigger.b <= 16, `right under the trigger: ${JSON.stringify(s)}`);
    ok(s.content.l < s.trigger.r && s.content.r > s.trigger.l, 'it overlaps the trigger horizontally');
    ok(s.content.l >= 0 && s.content.r <= s.viewWidth, `inside the window: ${JSON.stringify(s.content)}`);
    equal(s.pageWidth, width, 'the page does not scroll sideways');
    deepEqual([s.title, s.heading, s.bullets], ['Add a block', 'heading', 'none']);
    const look = await sizes();
    // Check page is the heavier word, as the next step.
    equal(look.trigger, look.check.replace(' 600 ', ' 400 '), 'the trigger is the size of its nav neighbours');
    deepEqual(await namedPopups(), [{ role: 'dialog', name: 'Add a block', labelledBy: true }],
      'the open palette is announced by its title');
  });
}

test('Escape closes the palette and puts focus back on the trigger', { skip }, async () => {
  await load(1280);
  await openPalette();
  await tab.key('Escape');
  const s = await until(state, (v) => v && !v.open, 'Escape did not close it');
  equal(s.focus, 'trigger');
  equal(s.expanded, 'false');
});

test('Escape gives the caret back to an author who was writing', { skip }, async () => {
  await load(1280);
  const writing = `document.activeElement?.matches('[data-block-id=p1] [data-slot=agility-text]')`;
  await tab.click('bp-agility [data-block-id=p1]');
  await until(() => tab.evaluate(writing), Boolean, 'the text did not open');
  await tab.evaluate('document.activeElement.setSelectionRange(4, 7)');
  await openPalette();
  await tab.key('Escape');
  await until(() => tab.evaluate(writing), Boolean, 'the text did not open again');
  deepEqual(await tab.evaluate(`[document.activeElement.selectionStart, document.activeElement.selectionEnd,
    document.querySelector(${JSON.stringify(POPOVER)}).open]`), [4, 7, false]);
});

test('a press outside closes the palette', { skip }, async () => {
  await load(375);
  await openPalette();
  await tab.click('.top h1');
  const s = await until(state, (v) => v && !v.open, 'a press outside did not close it');
  equal(s.expanded, 'false');
});

test('scrolling the palette reaches Form group with the inspector sheet up', { skip }, async () => {
  await load(1280, 1150);
  await tab.click('bp-agility [data-block-id=h1]');
  equal(await tab.evaluate(`getComputedStyle(document.querySelector('.inspector')).position`), 'sticky');
  const { content } = await openPalette();
  const pageY = await tab.evaluate('scrollY');
  const wheel = () => tab.send('Input.synthesizeScrollGesture', {
    x: (content.l + content.r) / 2, y: (content.t + content.b) / 2,
    yDistance: -1000, speed: 6000, gestureSourceType: 'mouse', preventFling: true,
  });
  const template = '[data-template-id=form-group] [data-slot=button]';
  await wheel();
  await until(() => tab.evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(template)});
    const { x, y, width, height } = button.getBoundingClientRect();
    return button.closest('ui-popover-content').scrollTop > 0
      && button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })()`), Boolean, 'the Form group button could not be reached by scrolling');
  // A further wheel gesture at the list's end must stay inside the palette.
  await wheel();
  await tab.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  equal(await tab.evaluate('scrollY'), pageY, 'wheel events inside the palette keep the page and anchor still');
  await tab.click(template);
  const draft = new URL('/api/draft', server.url);
  await until(() => fetch(draft).then((r) => r.json()),
    (d) => d?.section.blocks.some(({ id }) => id === 'form-group-form-1'), 'the form group was not saved');
});

test('an insert closes the palette, focuses the new block and saves one undo step', { skip }, async () => {
  await load(1280);
  await openPalette();
  await pressInView(tab, '[data-template-id=hero] [data-slot=button]'); // below the fold in the menu
  const s = await until(state, (v) => v && !v.open, 'the insert did not close it');
  equal(s.focus, 'hero-title-1', 'focus lands on the first new block');
  const draft = () => fetch(new URL('/api/draft', server.url)).then((r) => r.json());
  const ids = (d) => d?.section.blocks.map(({ id }) => id);
  await until(draft, (d) => ids(d)?.includes('hero-title-1'), 'the insert was not saved');
  equal(await tab.evaluate(`document.querySelector('ui-button[aria-label=Undo] [data-slot=button]').title`),
    'Undo: insert Hero');
  await until(() => tab.evaluate(`document.querySelector('bp-agility').readOnly === false`), Boolean, 'save hung');
  // The new block is lifted clear of the inspector's sheet, which can scroll the editor's bar away: bring Undo back.
  await tab.evaluate(`document.querySelector('ui-button[aria-label=Undo] [data-slot=button]')
    .scrollIntoView({ block: 'nearest' })`);
  await tab.click('ui-button[aria-label=Undo] [data-slot=button]');
  await until(draft, (d) => d && !ids(d).includes('hero-title-1'), 'undo did not take the blocks back');
});
