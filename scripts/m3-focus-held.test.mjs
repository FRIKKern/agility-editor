// A control can move between the reading of its place and the picture of its ring. In CI, View HTML source in the Email
// preview had its ring by its style, and all sixteen pixels were the page's colour. No browser here: a tab that answers
// from a clock that goes one step on for each event, and draws the control where it stands at that moment.
import { equal, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { ring } from './lib/m3-focus.mjs';

const INK = [10, 10, 10], PAGE = [253, 252, 251];
const SHADOW = 'rgb(10, 10, 10) 0px 0px 0px 2px inset, rgb(253, 252, 251) 0px 0px 0px 4px inset';

/** @param {number[][][]} rows */
function png(rows) {
  const chunk = (/** @type {string} */ kind, /** @type {Buffer} */ data) => {
    const body = Buffer.concat([Buffer.from(kind, 'latin1'), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(rows[0].length, 0);
  head.writeUInt32BE(rows.length, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const data = Buffer.concat(rows.map((row) => Buffer.from([0, ...row.flat()])));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head),
    chunk('IDAT', deflateSync(data)), chunk('IEND', Buffer.alloc(0))]);
}

/** `topAt` gives the control's top edge after so many events, and `drawnAt` the edge the picture shows.
 * @param {(event: number) => number} topAt @param {boolean} [painted] @param {(event: number) => number} [drawnAt] */
function fake(topAt, painted = true, drawnAt = topAt) {
  const seen = { events: 0, pictures: 0 };
  const evaluate = async (/** @type {string} */ expression) => {
    const y = topAt(seen.events++);
    if (!expression.includes('activeElement')) return true;
    return { x: 720, y, side: false, bottom: false, selected: false, left: 0, top: 0, height: 844, shadow: SHADOW,
      border: 1, outline: 'rgba(0, 0, 0, 0)', width: 2, offset: 2 };
  };
  const send = async (/** @type {string} */ method, /** @type {any} */ { clip }) => {
    equal(method, 'Page.captureScreenshot');
    const y = drawnAt(seen.events++);
    seen.pictures++;
    // The border's row is the page's colour here, then two rows of ink, then the gap.
    const rows = Array.from({ length: clip.height }, (_, i) => {
      const down = clip.y + i - y;
      return Array(clip.width).fill(painted && (down === 1 || down === 2) ? INK : PAGE);
    });
    return { data: png(rows).toString('base64') };
  };
  return { tab: { evaluate, send }, seen };
}

test('a control that stands still is graded on two pictures that are the same', async () => {
  const { tab, seen } = fake(() => 229);
  ok(await ring(tab, 'still') >= 3);
  equal(seen.pictures, 2);
});

test('a control that moves at any moment before or during its picture is graded where it comes to rest', async () => {
  for (let moment = 1; moment <= 8; moment++) {
    const { tab } = fake((event) => event < moment ? 229 : 429);
    ok(await ring(tab, 'moved at ' + moment) >= 3, 'moved at ' + moment);
  }
});

test('a picture from before the last scroll is not graded, though the place is right', async () => {
  const { tab, seen } = fake(() => 229, true, (event) => event < 3 ? 429 : 229);
  ok(await ring(tab, 'late') >= 3);
  equal(seen.pictures, 3);
});

test('a missing ring fails, on a control that stands still and on one that moved', async () => {
  const still = fake(() => 229, false);
  await rejects(ring(still.tab, 'bare'), /bare focus contrast 0/);
  equal(still.seen.pictures, 2, 'no more pictures of a control that held still');
  for (let moment = 1; moment <= 8; moment++) {
    await rejects(ring(fake((event) => event < moment ? 229 : 429, false).tab, 'bare'), /bare focus contrast 0/);
  }
});

test('a control that comes to rest out of the window fails, and so does one that never rests', async () => {
  await rejects(ring(fake((event) => event < 2 ? 229 : 900).tab, 'gone'), /gone ring off screen at 900/);
  await rejects(ring(fake((event) => 100 + event).tab, 'restless'), /restless never held still for its picture/);
});
