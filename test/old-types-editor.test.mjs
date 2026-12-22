// In the editor a type that can't be edited shows its words and is marked read-only, on screen, in the block's
// description and beside the canvas. It opens no text box, and Turn into refuses it instead of losing words. Hostile
// blocks (very deep, very large, script text, getters, throwing proxies) still give words or a plain line, quickly.
// jsdom, no browser: looks, focus and screen reader speech are not covered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderCanvas } from '../src/canvas/grid.js';
import { blockHtml } from '../src/canvas/page-render.js';
import { syncRoving } from '../src/canvas/roving.js';
import { textField } from '../src/canvas/text-host.js';
import { createBlockInspector } from '../src/chrome/block-inspector.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { proofIssueList } from '../src/core/proof-issues.js';
import { webBlock } from '../src/model/plain-block.js';
import { applyTurnInto } from '../src/ops/turn-into.js';
import { EXAMPLES, INVENTED, LEFT_OUT, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

/** The examples whose content has fields in the editor, or, for a divider, nothing to edit. */
const EDITABLE = ['action', 'callout', 'divider', 'heading', 'image', 'list', 'paragraph'];
const READ_ONLY = Object.entries({ ...EXAMPLES, ...INVENTED }).filter(([name]) => !EDITABLE.includes(name));

/** The block on the editor's canvas. @param {any} block */
function tileOf(block, { frame = 'wide', showTypeNames = true } = {}) {
  const { document } = new JSDOM('<main></main>').window, canvas = document.querySelector('main');
  renderCanvas(canvas, pageOf(block).sections[0], frame, { selected: ['old'], lifted: null, showTypeNames });
  syncRoving(canvas);
  const tile = canvas.querySelector('[data-block-id=old]');
  return { tile, label: tile.querySelector('[data-slot=agility-read-only]'),
    said: document.getElementById(tile.getAttribute('aria-describedby')).textContent };
}

test('a type that can’t be edited shows its words, its name and that it is read-only', () => {
  for (const [name, { block, words }] of READ_ONLY) {
    for (const frame of ['wide', 'compact']) {
      const { tile, label, said } = tileOf(block, { frame }), content = tile.firstElementChild;
      assert.deepEqual(missing(content.textContent, words), LEFT_OUT[name] ?? [], `${name}, ${frame}`);
      assert.notEqual(content.textContent.trim(), '', `${name} is never an empty paragraph`);
      assert.match(label.textContent, /^[A-Z].*: read-only$/, name);
      assert.match(said, /\. Read-only$/, `${name}: ${said}`);
      assert.ok(tile.hasAttribute('data-selected') && tile.hasAttribute('data-arrangeable') || frame === 'compact');
    }
  }
  assert.equal(tileOf(INVENTED['x-forecast'].block).label.textContent, 'X forecast: read-only');
  assert.equal(tileOf({ type: 'ingress' }).tile.firstElementChild.textContent, 'Lead paragraph', 'an empty one');
});

/** The panel beside the canvas. @param {import('node:test').TestContext} t */
function inspector(t) {
  const { window } = new JSDOM('');
  const parser = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    if (parser) Object.defineProperty(globalThis, 'DOMParser', parser);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
  });
  return createBlockInspector(window.document, { onPatch: () => assert.fail('nothing to apply') });
}

test('the label, a screen reader’s name and the panel call a type the same', (t) => {
  const { panel, sync } = inspector(t);
  const cases = READ_ONLY.map(([, { block }]) => block).concat({ type: 'h2', text: 'Words' }, { type: 'bulletList',
    items: ['One'] });
  for (const block of cases) {
    const { tile, label } = tileOf(block), name = label.textContent.replace(/: read-only$/, '');
    assert.match(tile.getAttribute('aria-label'), new RegExp(`^${name}(?::|$)`), block.type);
    sync({ block: { ...block, id: 'old' } });
    assert.ok(panel.querySelector('[data-slot=agility-block-empty]').textContent.startsWith(`${name} is read-only`));
  }
});

test('a type that can be edited has no such label, and the reader’s page never has one', () => {
  for (const name of EDITABLE) assert.equal(tileOf(EXAMPLES[name].block).label, null, name);
  for (const [name, { block }] of READ_ONLY) {
    assert.equal(tileOf(block, { showTypeNames: false }).label, null, name);
    assert.doesNotMatch(SURFACES['published page'](pageOf(block)), /read-only/i, name);
  }
});

test('it opens no text box on the canvas and no fields beside it', (t) => {
  const { panel, sync } = inspector(t);
  const hint = panel.querySelector('[data-slot=agility-block-empty]'), start = hint.textContent;
  for (const [name, { block }] of READ_ONLY) {
    assert.equal(textField({ ...block, id: 'old' }), null, name);
    sync({ block: { ...block, id: 'old' } });
    assert.match(hint.textContent, /^[A-Z].* is read-only here\. You can move or delete it\./, name);
    assert.equal(hint.hidden, false);
    assert.deepEqual([...panel.querySelectorAll('div[data-block-type]')].filter((group) => !group.hidden), [], name);
  }
  sync({ block: { id: 'old', type: 'heading', heading: 'Words' } });
  assert.equal(hint.hidden, true);
  sync({ block: null });
  assert.equal(hint.textContent, start);
});

test('Check page names it by its own type, and points to no field', () => {
  const block = { ...EXAMPLES.chart.block, id: 'old' };
  const [issue] = proofIssueList([{ id: 'clipped-text', status: 'fail', measured: 1, threshold: 0 }],
    [{ law: 'clipped-text', blockId: 'old', widths: [320] }], [block]);
  assert.match(issue.text, /^The words in Chart “Coverage over time” are cut off/);
  assert.deepEqual([issue.type, issue.fix], ['chart', undefined]);
});

test('Check page does not ask for a picture where a figure is around words', () => {
  const [section] = pageOf(EXAMPLES.figure.block).sections;
  assert.deepEqual(createSurfaceParity(section)().gaps, []);
  assert.equal(createSurfaceParity(pageOf({ type: 'figure', alt: 'A map' }).sections[0])().gaps.length, 1);
});

test('Turn into refuses a type with no contract, and its words stay', () => {
  for (const name of ['ingress', 'blockquote', 'bar-chart', 'section', 'x-forecast']) {
    const [section] = pageOf({ ...EXAMPLES, ...INVENTED }[name].block).sections, before = structuredClone(section);
    for (const type of ['paragraph', 'heading', 'callout']) {
      assert.throws(() => applyTurnInto(/** @type {any} */ (section),
        { op: 'turn-into', id: 'old', type, map: {}, drops: [] }), { name: 'OpRefused' }, `${name} to ${type}`);
    }
    assert.deepEqual(section, before);
  }
});

/** A section in a section, `depth` deep, one paragraph at the bottom. @param {number} depth */
function nest(depth) {
  /** @type {any} */ let block = { type: 'paragraph', text: 'At the bottom' };
  for (let i = 0; i < depth; i++) block = { type: 'section', blocks: [block] };
  return block;
}

test('deep and large blocks give their words, or say that the rest is too long', () => {
  for (const [surface, draw] of Object.entries(SURFACES)) {
    // A stored section may nest 64 levels of JSON (model/migrate-section-read.js): some 28 sections.
    for (const depth of [1, 5, 6, 12, 28]) {
      assert.match(draw(pageOf(nest(depth))), /At the bottom/, `${depth} deep on ${surface}`);
    }
  }
  assert.throws(() => SURFACES['published page'](pageOf(nest(40))), /not drawn \(422\)/, 'a deeper page is refused');
  const items = Array.from({ length: 30000 }, (_, i) => ({ label: `Row ${i}`, value: i }));
  {
    const make = webBlock;
    const deep = { type: 'section', blocks: [{ type: 'paragraph', text: 'On top' }, nest(60)] };
    assert.match(JSON.stringify(make(deep)), /On top.*The rest is too long to show here\./);
    const started = performance.now();
    assert.match(JSON.stringify(make({ type: 'bar-chart', bars: items })), /Row 1: 1.*The rest is too long/);
    assert.match(JSON.stringify(make({ type: 'ingress', text: 'word '.repeat(400000) })), /word word.*too long/);
    assert.ok(performance.now() - started < 10000, 'a large block does not hold the page up');
  }
  assert.match(SURFACES.editor(pageOf({ type: 'bar-chart', bars: items.slice(0, 2000) })), /Row 1999: 1999/);
});

test('stored markup stays text', () => {
  const text = '<script>alert(1)</script><img src=x onerror=alert(1)>';
  for (const block of [{ type: 'ingress', text }, { type: 'x-news', title: text, caption: '"><b>' }]) {
    for (const [surface, draw] of Object.entries(SURFACES)) {
      // Only the author sees the words of a type nobody knows.
      if (block.type === 'ingress' || surface === 'editor') assert.match(draw(pageOf(block)), /<script>alert/, surface);
    }
    const { tile } = tileOf(block);
    assert.equal(tile.querySelector('script, img, b'), null);
    const { document } = new JSDOM(`<div>${blockHtml(/** @type {any} */ ({ ...block, id: 'old' }), [], new Set())}`)
      .window;
    assert.equal(document.querySelector('script, img, b'), null);
  }
});

test('no getter runs, and a proxy that throws has no words', () => {
  const never = () => assert.fail('a getter ran');
  const getter = Object.defineProperties({ type: 'note', label: 'Plain' }, {
    text: { get: never, enumerable: true }, odd: { get: never, enumerable: true } });
  const hostile = new Proxy({}, { ownKeys() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw 1; } });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  /** @type {any} */ const loop = { type: 'section', title: 'Round' };
  loop.blocks = [{ type: 'paragraph', text: 'Once' }, loop];
  {
    const make = webBlock;
    assert.match(JSON.stringify(make(getter)), /Plain/);
    for (const bad of [hostile, revoked]) assert.equal(make(bad), bad);
    for (const inside of [hostile, revoked]) {
      const block = { type: 'note', label: 'Outside', content: [inside], slots: { body: inside }, odd: inside };
      assert.match(JSON.stringify(make(block)), /Outside/);
    }
    assert.match(JSON.stringify(make(loop)), /Once[^]*too long/);
    for (const type of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      assert.match(JSON.stringify(make({ type, title: 'Named oddly' })), /can’t be shown here/, type);
    }
  }
});
