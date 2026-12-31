import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { article, open, quiet, sleep, view } from '../test-support/held-article.mjs';
import { carry } from '../test-support/landing-stops.mjs';

const key = name => view.document.activeElement.dispatchEvent(
  new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

for (const how of ['yes', 'no', 'redraw then yes', 'open text then redraw then yes'])
  test(`a picture passes a paragraph, late ${how}`, async t => {
    const yes = how !== 'no';
    const answer = Promise.withResolvers();
    let asked = 0;
    const page = open(t, 5, { accept() { asked++; return answer.promise; } });
    const { editor, canvas, node, hand } = page;
    const write = async () => {
      editor.focusBlock('b1');
      key('Enter');
      await quiet();
      const box = view.document.activeElement;
      equal(box.localName, 'textarea');
      box.setRangeText('!', 5, 5, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      return box;
    };
    const started = how.startsWith('open') ? null : await write();
    const [x, y] = await carry(page, 'b2', 0, -50);
    const frames = [];
    t.mock.method(view, 'requestAnimationFrame', run => frames.push(run));
    const frame = () => frames.splice(0).forEach(run => run());
    await hand.up(canvas, { x, y });
    equal(asked, 1);
    frame();
    equal(node('b2').style.gridRow, '2 / 3');
    await sleep(0); // press-on.js releases the press in the next turn.
    const box = started ?? await write();
    box.focus();
    frame();
    frame();
    const scroll = t.mock.method(view, 'scrollBy', () => {});
    if (how.includes('redraw')) {
      editor.refreshValues();
      equal(node('b2').style.gridRow, '3 / 4');
      equal(scroll.mock.callCount(), 0, 'the redraw must not scroll to the text');
    }
    equal(canvas.style.overflowAnchor, 'none', 'still waiting');
    const composing = how === 'redraw then yes';
    if (composing) box.dispatchEvent(new view.CompositionEvent('compositionstart', { bubbles: true }));
    if (yes) answer.resolve({ rev: '2', field_revs: {} }); else answer.reject(new Error('No'));
    await quiet();
    frame();
    equal(canvas.style.overflowAnchor, 'none');
    frame();
    if (composing) {
      equal(node('b2').style.gridRow, '3 / 4', 'drawing waits for the letter');
      box.dispatchEvent(new view.CompositionEvent('compositionend', { bubbles: true }));
      await sleep(0);
      equal(node('b2').style.gridRow, '2 / 3');
      frame();
      frame();
    }
    equal(canvas.style.overflowAnchor, '');
    equal(scroll.mock.callCount(), 0, 'the answer must not scroll to the text');
    equal(page.order(), yes ? 'b0,b2,b1,b3,b4' : 'b0,b1,b2,b3,b4');
    ok(box === view.document.activeElement && node('b1').contains(box));
    deepEqual([box.value, box.selectionStart, box.selectionEnd], ['Words! of 1', 6, 6]);
  });

for (const end of ['Escape', 'lostpointercapture']) test(`${end} leaves no copy before the next frame`, async t => {
  const section = article(5);
  delete section.layout.article;
  const page = open(t, 5, { page: section, frame: 'compact' });
  const { editor, canvas, hand } = page;
  await carry(page, 'b2', 0, -80);
  const copies = () => [...editor.children].filter(child => child.inert);
  const layer = editor.querySelector('[data-held]');
  ok(layer && copies().includes(layer));
  equal(copies().length, 2, 'the hand and the hidden page');
  if (end === 'Escape') key(end); else hand.send(canvas, end, { x: 300, y: 190 });
  equal(layer.parentNode === editor, false, 'the hand is gone');
  equal(copies().length, 0);
  equal(page.node('b2').firstElementChild.style.visibility, '');
});
