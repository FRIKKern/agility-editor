// The bottom sheet can travel up with the preview until it reaches its sticky position.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function page() {
  const { window: win } = new JSDOM(`<main><div data-slot="agility-preview-dock"><section>
    <h2 tabindex="-1">Email preview</h2></section></div>
    <aside style="position:sticky; bottom:0"></aside></main>`, { pretendToBeVisual: true });
  const doc = win.document, aside = doc.querySelector('aside'), heading = doc.querySelector('h2');
  const frames = [], lifts = [];
  win.requestAnimationFrame = (fn) => frames.push(fn);
  const paint = () => frames.splice(0).forEach((fn) => fn());
  win.scrollBy = ({ top }) => { lifts.push(top); win.scrollY += top; };
  const box = (top, height) => ({ top, bottom: top + height, left: 32, right: 288 });
  heading.getBoundingClientRect = () => box(514 - win.scrollY, 48);
  aside.getBoundingClientRect = () => box(Math.max(352, 449 - win.scrollY), 216);
  keepSheetFocusInView(win, aside);
  heading.focus();
  return { win, heading, aside, paint, lifts, frames };
}

test('Email rises again when the first lift took the inspector with it, then stops', (t) => {
  const { win, heading, aside, paint, lifts, frames } = page();
  t.after(() => win.close());
  paint();
  assert.deepEqual(lifts, [129]);
  assert.ok(heading.getBoundingClientRect().top > aside.getBoundingClientRect().top);
  for (let i = 0; i < 6; i++) paint();
  assert.equal(heading.getBoundingClientRect().bottom, aside.getBoundingClientRect().top - 16);
  assert.deepEqual(lifts, [129, 97]);
  assert.equal(frames.length, 0);
});

test('a sheet that settles over just the ring after a clear first frame still gets a lift', (t) => {
  const { win, aside, paint, lifts } = page();
  t.after(() => win.close());
  let top = 600;
  aside.getBoundingClientRect = () => ({ top, left: 0, right: 320 });
  paint();
  assert.deepEqual(lifts, []);
  top = 564;
  paint();
  assert.deepEqual(lifts, [14]);
});

test('a preview lift yields to a new focus, a wheel, a press or an intervening scroll', (t) => {
  for (const action of ['blur', 'wheel', 'pointerdown', 'keydown', 'touchmove', 'scroll']) {
    const { win, heading, paint, lifts } = page();
    t.after(() => win.close());
    paint();
    if (action === 'blur') heading.blur();
    else if (action === 'scroll') win.scrollY -= 10;
    else win.dispatchEvent(new win.Event(action));
    paint();
    assert.deepEqual(lifts, [129], action);
  }
});

test('even a sheet that keeps moving with focus cannot start a scroll loop', (t) => {
  const { win, aside, paint, lifts, frames } = page();
  t.after(() => win.close());
  aside.getBoundingClientRect = () => ({ top: 561 - win.scrollY, left: 0, right: 320 });
  for (let i = 0; i < 10; i++) paint();
  assert.ok(lifts.length > 1 && lifts.length <= 4);
  assert.equal(frames.length, 0);
});
