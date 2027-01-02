// Use the east handle, including the frame between letting go and measuring the page again.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openRoom, view } from '../test-support/held-room.mjs';

const frame = () => new Promise((done) => view.requestAnimationFrame(done));
const flights = (page, id) => page.running.filter((one) => one.id === id && one.keys[0].transform);
const paper = (page, id) => page.looks(id).paper.map((sheet) => sheet.seen);

function release(page, id, end, x, y) {
  if (end === 'Escape') page.node(id).dispatchEvent(new view.KeyboardEvent('keydown', { key: end, bubbles: true }));
  else page.hand.send(page.canvas, 'pointerup', { x, y });
}

async function carry(page, id, end) {
  page.editor.select([id]);
  const y = page.band(id).top + 20;
  await page.take(id, 160, y);
  page.hand.send(page.canvas, 'pointermove', { x: 220, y: y + 190 }, { buttons: 1 });
  await frame();
  release(page, id, end, 220, y + 190);
  await frame();
  deepEqual(paper(page, id), [1]);
}

// The test page draws each block 480 px wide, even after a new width is stored.
async function pull(page, id, end) {
  page.editor.select([id]);
  const node = page.node(id), y = page.band(id).top + 40, was = page.places();
  await page.hand.down(node.querySelector('[data-resize=e]'), { x: 600, y });
  page.hand.send(page.canvas, 'pointermove', { x: 540, y }, { buttons: 1 });
  equal(node.style.width, '420px');
  release(page, id, end, end === 'store' ? 540 : 600, y);
  equal(page.node(id).style.width, '');
  equal(page.places() === was, end !== 'store');
}

for (const end of ['back at its width', 'Escape']) {
  for (const pair of [false, true]) test(`its own handle, ${end}, another card: ${pair}`, async (t) => {
    const page = openRoom(t, 6);
    await carry(page, 'b1', 'drop');
    equal(page.order(), 'b0,b2,b3,b1,b4,b5');
    if (pair) {
      page.pass(20);
      await carry(page, 'b4', 'Escape');
      deepEqual(paper(page, 'b1'), [1]);
    }
    page.pass(100);
    const runs = flights(page, 'b1');
    equal(runs.length, 2);
    await pull(page, 'b1', end);
    await frame();
    deepEqual(paper(page, 'b1'), [1]);
    ok(runs.every((one) => page.running.includes(one)), 'the words and paper keep their flight');
    page.pass(150);
    deepEqual(paper(page, 'b1'), [0.5]);
    if (pair) deepEqual(paper(page, 'b4'), [1]);
    page.pass(50);
    deepEqual(paper(page, 'b1'), [0]);
    if (pair) {
      page.pass(100);
      deepEqual(paper(page, 'b4'), [0.5]);
    }
    await page.rest();
    deepEqual(page.left(), []);
  });

  for (const near of [true, false]) test(`pull twice, ${end}, neighbour ${near ? 'almost home' : 'far away'}`,
    async (t) => {
      const page = openRoom(t, 6);
      await pull(page, 'b1', 'store');
      page.grow(1, 40); // The narrower text takes another line.
      await frame();
      const [run] = flights(page, 'b2');
      equal(run.keys[0].transform, 'translate(0px, -40px)');
      deepEqual(paper(page, 'b2'), []);
      page.pass(near ? 180 : 50);
      await pull(page, 'b1', end);
      page.pass(near ? 2 : 10); // 0.4 px or 2 px before the next frame.
      await frame();
      const now = flights(page, 'b2');
      equal(now.length, 1);
      equal(now[0] === run, near);
      equal(now[0].keys[0].transform, near ? 'translate(0px, -40px)' : 'translate(0px, -30px)');
      equal(now[0].how.duration - now[0].currentTime, near ? 18 : 200);
      await page.rest();
      deepEqual(page.left(), []);
    });
}

test('pulling its own handle during the fade leaves the fade alone', async (t) => {
  const page = openRoom(t, 6);
  await carry(page, 'b1', 'drop');
  page.pass(240);
  deepEqual(paper(page, 'b1'), [0.6]);
  await pull(page, 'b1', 'back at its width');
  await frame();
  page.pass(30);
  deepEqual(paper(page, 'b1'), [0.3]);
  await page.rest();
  deepEqual(page.left(), []);
});

test('storing another width redraws the page and the words go on without paper', async (t) => {
  const page = openRoom(t, 6);
  await carry(page, 'b1', 'drop');
  page.pass(100);
  const node = page.node('b1');
  await pull(page, 'b4', 'store');
  await frame();
  ok(!node.isConnected);
  deepEqual(paper(page, 'b1'), []);
  const words = page.node('b1').firstElementChild;
  deepEqual(flights(page, 'b1').filter((one) => one.node === words).map((one) => one.keys[0].transform),
    ['translate(30px, 15px)']);
  await page.rest();
  deepEqual(page.left(), []);
});

for (const ms of [100, 198]) test(`another handle released unchanged after ${ms} ms`, async (t) => {
  const page = openRoom(t, 6);
  await carry(page, 'b1', 'drop');
  page.pass(ms);
  await pull(page, 'b4', 'back at its width');
  await frame();
  const moves = flights(page, 'b1');
  deepEqual(moves.map((one) => one.keys[0].transform), ms === 198 ? [] : Array(2).fill('translate(30px, 15px)'));
  if (ms === 100) page.pass(250);
  deepEqual(paper(page, 'b1'), [1]);
  page.pass(50);
  deepEqual(paper(page, 'b1'), [0.5]);
  page.pass(50);
  deepEqual(paper(page, 'b1'), [0]);
  await page.rest();
  deepEqual(page.left(), []);
});
