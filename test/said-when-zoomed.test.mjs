// The author has zoomed in with their fingers, or the phone did it as a small text field got the focus: what the bar
// says is shown at the edge of what they see, once that rests. The boxes and the browser's top layer are made up here,
// in a phone's window of 390 × 844 px. What a real phone does can't be shown here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { putSaid, saidPlace, sayIn, stopSaid } from '../src/chrome/said-place.js';

const box = (top, height, left = 0, width = 390) => ({ top, height, left, width, bottom: top + height,
  right: left + width });
const REST = 420;

/** The place is `at` px down; its words are `words` px wide, and 40 px high in one line. */
function page(t, at, words = 160) {
  const { window: win } = new JSDOM('<bp-agility><div data-slot=agility-bar></div>'
    + '<textarea style="font-size: 16px"></textarea></bp-agility>', { pretendToBeVisual: true });
  const doc = win.document, editor = doc.querySelector('bp-agility'), text = doc.querySelector('textarea');
  const eye = Object.assign(new win.EventTarget(), { offsetTop: 0, offsetLeft: 0, height: 844, width: 390, scale: 1 });
  const it = { at, words, left: 0, from: 0, high: 0, caret: 2000, looks: 0, puts: [] }, layer = new Set();
  Object.defineProperty(win, 'visualViewport', { value: eye });
  win.ResizeObserver = class { observe() {} disconnect() {} };
  win.IntersectionObserver = class {
    constructor(run) { this.run = run; }
    observe(node) {
      it.looks += 1;
      this.on = true;
      setTimeout(() => {
        if (!this.on) return;
        // The browser's own answer is about the whole window, not the part that is zoomed in on.
        const place = node.getBoundingClientRect(), top = Math.max(place.top, 0);
        const high = Math.max(0, Math.min(place.bottom, 844) - top);
        this.run([{ boundingClientRect: place, intersectionRect: high ? box(top, high) : box(0, 0, 0, 0) }]);
      });
    }
    disconnect() { this.on = false; }
  };
  Object.assign(win.HTMLElement.prototype, {
    showPopover() { layer.add(this); it.puts.push('up'); }, hidePopover() { layer.delete(this); it.puts.push('down'); },
  });
  win.Element.prototype.getBoundingClientRect = function () {
    if (this.dataset?.slot === 'agility-said') return box(it.at, 40, it.left);
    if (this === note) return box(it.at, 40, it.left + it.from, it.words);
    if (this.dataset?.slot === 'agility-said-line') {
      if (this.style.width !== 'fit-content') return box(it.at, 40, it.left);
      const wide = Math.min(it.words, parseFloat(this.style.maxWidth) || 390);
      const high = it.high && Math.min(it.high, parseFloat(this.style.maxHeight) || it.high);
      return box(it.at, high || 40 * Math.ceil(it.words / wide), 0, wide);
    }
    return this === text ? box(it.caret, 30) : box(0, 0, 0, 0);
  };
  doc.elementsFromPoint = () => [doc.body];
  const note = doc.createElement('p'), line = saidPlace(editor);
  line.style.fontSize = '14px';
  putSaid(editor, [note], 'answer');
  t.after(() => stopSaid(editor));
  const edges = () => line.style.inset.split(' ').filter((one) => one !== 'auto').map(parseFloat);
  return { win, doc, it, eye, line, text, up: () => layer.has(line), edges,
    say: async (words) => { sayIn(note, words); await pause(60); },
    /** What a phone shows at `scale`, from `left` and `top` on. */
    look(scale, left = 0, top = 0, high = 844) {
      const turned = scale !== eye.scale;
      Object.assign(eye, { scale, offsetLeft: left, offsetTop: top, width: 390 / scale, height: high / scale });
      eye.dispatchEvent(new win.Event(turned ? 'resize' : 'scroll'));
    } };
}

test('zoomed in, what is said out of sight is seen inside what the author sees', async (t) => {
  const { say, look, up, edges, line } = page(t, -300);
  look(2, 100, 200);
  await pause(REST);
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges()], [true, [208, 108]]);
  assert.equal(line.style.maxHeight, '195px', 'half of what is seen, with its edge');
});

test('a long message is as wide as what is seen at most, with air on both sides', async (t) => {
  const { say, look, up, edges, line } = page(t, -300, 380);
  look(2, 100, 200);
  await pause(REST);
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges(), line.style.maxWidth], [true, [208, 108], '179px']);
});

test('the place is in sight only where its words are, also to the sides', async (t) => {
  const { say, look, up, it } = page(t, 100);
  look(2);
  await pause(REST);
  await say('Not saved.');
  assert.equal(up(), false, 'the words are 160 px wide, and 195 px are seen');
  look(2, 150);
  await pause(REST);
  assert.equal(up(), true, 'their beginning is to the left of what is seen');
  look(2, 0);
  await pause(REST);
  assert.equal(up(), false, 'and in their place again');
  it.words = 300;
  await say('Not saved: the server didn’t answer.');
  assert.equal(up(), true, 'their end is to the right');
  // At the right end of the line, as in the row of Agility's own page on a phone.
  Object.assign(it, { words: 150, from: 240 });
  look(2, 0, 1);
  await pause(REST);
  await say('Not saved.');
  assert.equal(up(), true);
  look(2, 195);
  await pause(REST);
  assert.equal(up(), false);
});

test('words that a style keeps on one line are not cut: without room for them they stay in their place', async (t) => {
  const { say, look, up, doc } = page(t, -300), note = doc.querySelector('[data-slot=agility-said-line] p');
  Object.defineProperties(note, { scrollWidth: { value: 300 }, clientWidth: { get: () => it.wide } });
  const it = { wide: 300 };
  look(2);
  await pause(REST);
  await say('Not saved.');
  assert.equal(up(), true);
  it.wide = 179;
  await say('Not saved: the server didn’t answer.');
  assert.equal(up(), false);
});

test('while the author pans it stays where it is, and is put in place once, when that rests', async (t) => {
  const { say, look, up, edges, it } = page(t, -300);
  look(2);
  await pause(REST);
  await say('Not saved.');
  const { looks } = it;
  it.puts.length = 0;
  for (let left = 10; left <= 100; left += 10) {
    look(2, left, left);
    await pause(30);
    assert.deepEqual([up(), edges(), it.looks], [true, [8, 8], looks]);
  }
  await pause(REST);
  assert.deepEqual([up(), edges(), it.looks, it.puts], [true, [108, 108], looks + 1, []]);
});

test('a pinch puts it back at once, and it comes again when the fingers rest', async (t) => {
  const { say, look, up, it } = page(t, -300);
  await say('Not saved.');
  assert.equal(up(), true);
  it.puts.length = 0;
  for (const scale of [1.2, 1.5, 1.8]) {
    look(scale);
    assert.equal(up(), false, 'what was fitted to another scale could fill what is seen');
    await pause(60);
    assert.equal(up(), false);
  }
  await say('Not saved: the server didn’t answer.');
  assert.equal(up(), false, 'nor what is said meanwhile');
  await pause(REST);
  assert.deepEqual([up(), it.puts], [true, ['down', 'up']]);
  look(1);
  await pause(60);
  assert.equal(up(), true, 'zoomed out there is nothing to wait for');
});

test('it never covers the line with the caret: at the other edge, or in its place where neither is free', async (t) => {
  const { say, look, up, edges, it, text } = page(t, -300);
  text.getBoundingClientRect = () => box(it.caret, 30);
  it.caret = 20;
  text.focus();
  look(1.5, 0, 0, 450);
  await pause(REST);
  await say('Not saved.');
  assert.deepEqual([up(), edges()], [true, [300 - 40 - 8, 8]]);
  // The keyboard and the phone on its side leave 80 px.
  look(1.5, 0, 0, 120);
  await pause(REST);
  assert.equal(up(), false);
});

test('a field of one line keeps its caret free too, where it is higher than half of what is seen', async (t) => {
  // At 1.5 times, text at 200 % and the keyboard open: 260 × 132 px are seen, and the field is 72 px high.
  const { doc, it, line, look, say, up, edges } = page(t, -300, 200), field = doc.createElement('input');
  doc.querySelector('bp-agility').append(field);
  field.style.fontSize = line.style.fontSize = '28px';
  field.getBoundingClientRect = () => box(150, 72, 70, 230);
  it.left = 112;
  field.focus();
  look(1.5, 60, 150, 198);
  await pause(REST);
  await say('Not saved.');
  assert.deepEqual([up(), edges()], [true, [234, 112]]);
});

test('the words’ place is where it is now, also when the page has gone both ways at the same scale', async (t) => {
  const { win, it, look, say, up, edges } = page(t, -50, 80);
  it.left = 120;
  look(2, 100, 100, 400);
  await pause(REST);
  await say('Not saved.');
  assert.deepEqual([up(), edges()], [true, [108, 120]]);
  // The row is in sight, but its words are to the left of what is seen.
  Object.assign(it, { left: 0, at: 150 });
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  assert.deepEqual([up(), edges()], [true, [108, 108]]);
  it.left = 110;
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  assert.equal(up(), false, 'and here they are seen in their place');
});

test('a long message has half of what is seen at most, with its edge, and scrolls', async (t) => {
  const { it, line, look, say, up, edges } = page(t, -300, 380);
  it.high = 160;
  Object.defineProperty(line, 'scrollHeight', { value: 160 });
  look(2, 100, 100, 400);
  await pause(REST);
  await say('Not saved: the server didn’t answer.');
  const { maxHeight, overflow, pointerEvents } = line.style;
  assert.deepEqual([up(), maxHeight, overflow, pointerEvents], [true, '84px', 'auto', 'auto'], '84 + 2 × 8 of 200');
  look(2, 100, 100.4, 400);
  await pause(REST);
  assert.deepEqual(edges(), [108.4, 108], 'its edge begins where what is seen does');
  look(2, 100, 100, 140);
  await pause(REST);
  assert.equal(up(), false, 'half of 70 px has no room for a line of words and its edge');
});

test('where only a few letters have room beside each other it stays in its place, on a phone from 3.05', async (t) => {
  const { say, look, up, line } = page(t, -300);
  for (const [scale, seen] of [[3, true], [3.1, false], [5, false], [3, true]]) {
    look(scale);
    await pause(REST);
    await say(`Not saved at ${scale}.`);
    assert.equal(up(), seen, `${scale}`);
  }
  // Text at 200 %.
  line.style.fontSize = '28px';
  for (const [scale, seen] of [[1.6, true], [1.7, false]]) {
    look(scale);
    await pause(REST);
    assert.equal(up(), seen, `${scale}, large text`);
  }
});

test('not zoomed in, every step of a scroll is answered at once, as before, and in the same place', async (t) => {
  const { win, say, look, up, edges, it, line } = page(t, -300);
  await say('Not saved.');
  assert.deepEqual([up(), edges(), line.style.maxWidth, line.style.maxHeight], [true, [8, 8], '374px', '422px']);
  const widths = [], { getBoundingClientRect } = win.Element.prototype;
  win.Element.prototype.getBoundingClientRect = function () {
    if (this === line) widths.push(line.style.width);
    return getBoundingClientRect.call(this);
  };
  for (const top of [100, 200, 300]) {
    const { looks } = it;
    look(1, 0, top, 500);
    await pause(60);
    assert.deepEqual([up(), edges(), it.looks], [true, [top + 8, 8], looks + 1]);
  }
  assert.deepEqual(widths, ['fit-content', 'fit-content', 'fit-content'], 'the line is measured once a step');
  widths.length = 0;
  look(1);
  it.at = 100;
  win.dispatchEvent(new win.Event('scroll'));
  await pause(60);
  assert.equal(up(), false);
  await say('Saved.');
  assert.deepEqual(widths, [], 'nor is it measured in its place');
});

test('taken down while the author pans, nothing comes after', async (t) => {
  const { say, look, up, it, doc } = page(t, -300);
  await say('Not saved.');
  look(2);
  stopSaid(doc.querySelector('bp-agility'));
  const { looks } = it;
  await pause(REST);
  assert.deepEqual([up(), it.looks], [false, looks]);
});
