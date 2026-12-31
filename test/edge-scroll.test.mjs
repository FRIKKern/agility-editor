import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgeScroll } from '../src/canvas/edge-scroll.js';

// What the first frame asks the window to scroll, in px. The window stands still, so there is no second frame.
function scroll(clientY, visualViewport, page = {}) {
  const { innerHeight = 844, clientHeight = innerHeight, top = -500, bottom = 1500 } = page;
  const requests = [];
  let frame;
  const win = {
    innerHeight, visualViewport, scrollY: 0,
    requestAnimationFrame(draw) { frame = draw; },
    scrollBy({ top }) { requests.push(Number(top.toFixed(3))); },
  };
  const ownerDocument = { defaultView: win, documentElement: { clientHeight } };
  const canvas = { ownerDocument, getBoundingClientRect: () => ({ top, bottom }) };
  const moved = edgeScroll(canvas, () => ({ clientY }));
  moved();
  frame?.(16);
  return requests;
}

test('without zoom the same 40 px above and 60 px below scroll, also without a visual viewport', () => {
  for (const view of [undefined, { offsetTop: 0, height: 844 }]) {
    assert.deepEqual(scroll(2, view), [-10.762]);
    assert.deepEqual(scroll(40, view), []);
    assert.deepEqual(scroll(784, view), []);
    assert.deepEqual(scroll(842, view), [11.058]);
  }
  assert.deepEqual(scroll(428, undefined, { innerHeight: 430 }), [11.058]);
});

for (const [where, offsetTop] of [['top', 0], ['middle', 160], ['bottom', 444]]) {
  test(`zoomed at the ${where} of the window, a block two pixels from either visible edge scrolls as before`, () => {
    const view = { offsetTop, height: 400, scale: 2 };
    assert.deepEqual(scroll(offsetTop + 2, view), [-10.762]);
    assert.deepEqual(scroll(offsetTop + 200, view), []);
    assert.deepEqual(scroll(offsetTop + 398, view), [11.058]);
  });
}

test('without zoom a horizontal scrollbar leaves the lower edge at the same place', () => {
  const view = { offsetTop: 0, height: 829, scale: 1 };
  const page = { innerHeight: 844, clientHeight: 829 };
  assert.deepEqual(scroll(784, view, page), []);
  assert.deepEqual(scroll(785, view, page), [2.386]);
});

test('a keyboard can make the visible window shorter without zoom, even with a scrollbar', () => {
  const view = { offsetTop: 0, height: 430, scale: 1 };
  assert.deepEqual(scroll(428, view), [11.058]);
  assert.deepEqual(scroll(428, view, { clientHeight: 829 }), [11.058]);
});

test('the limits of the canvas move with the visible edges', () => {
  const view = { offsetTop: 160, height: 400, scale: 2 };
  assert.deepEqual(scroll(162, view, { top: 239 }), [-10.762]);
  assert.deepEqual(scroll(162, view, { top: 240 }), []);
  assert.deepEqual(scroll(558, view, { bottom: 501 }), [11.058]);
  assert.deepEqual(scroll(558, view, { bottom: 500 }), []);
});
