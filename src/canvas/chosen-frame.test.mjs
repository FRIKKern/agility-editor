// One frame round blocks chosen together only when all inside it are chosen, and the line's weight follows the input.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { frameChosen, stopMark } from './chosen-frame.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const AREAS = { left: '1,1,3,9', middle: '1,9,3,17', right: '1,17,3,25', under: '3,1,4,25' };

function canvasOf(t) {
  const { window } = new JSDOM(`<i></i><div id="canvas">${Object.entries(AREAS).map(([id, area]) =>
    `<div id="${id}" data-slot="agility-block" data-area="${area}" aria-selected="false"></div>`).join('')}</div>`);
  t.after(() => window.close());
  const canvas = window.document.getElementById('canvas');
  const choose = (...ids) => {
    for (const block of canvas.querySelectorAll('[data-area]')) {
      block.setAttribute('aria-selected', String(ids.includes(block.id)));
    }
    frameChosen(canvas);
    const frames = [...canvas.querySelectorAll('[data-slot=agility-chosen]')];
    return { frames: frames.map(({ style }) => `${style.gridRow}, ${style.gridColumn}`),
      many: canvas.hasAttribute('data-many'), together: canvas.hasAttribute('data-together') };
  };
  return { window, canvas, choose };
}

test('blocks chosen together get one frame only when nothing else is inside it', t => {
  const { choose, canvas } = canvasOf(t);
  const none = { frames: [], many: false, together: false };
  deepEqual(choose('left'), none);
  deepEqual(choose('left', 'middle'), { frames: ['1 / 3, 1 / 17'], many: true, together: true });
  equal(canvas.querySelector('[data-slot=agility-chosen]').getAttribute('aria-hidden'), 'true');
  deepEqual(choose('left', 'right'), { frames: [], many: true, together: false }, 'the middle one is not chosen');
  deepEqual(choose('left', 'middle', 'right'), { frames: ['1 / 3, 1 / 25'], many: true, together: true });
  deepEqual(choose('left', 'under'), { frames: [], many: true, together: false });
  deepEqual(choose(...Object.keys(AREAS)), { frames: ['1 / 4, 1 / 25'], many: true, together: true });
  deepEqual(choose(), none);
});

test('a key anywhere on the page counts until the next press, and an editor taken down hears nothing', t => {
  const { window, canvas, choose } = canvasOf(t), keys = () => canvas.getAttribute('data-keys');
  const send = (type, at = {}) => window.document.querySelector('i').dispatchEvent(
    Object.assign(new window.Event(type, { bubbles: true }), at));
  choose('left');
  send('pointerdown');
  equal(keys(), null);
  choose('middle');
  equal(keys(), null, 'choosing does not change it');
  send('keydown');
  equal(keys(), '');
  send('pointermove', { clientX: 5, clientY: 5 });
  equal(keys(), 'before', 'the pointer moves: the keyboard still came last');
  send('pointerdown');
  equal(keys(), null);
  stopMark(canvas);
  send('keydown');
  equal(keys(), null);
  choose('left');
  send('keydown');
  equal(keys(), '', 'drawn again, it listens again');
});
