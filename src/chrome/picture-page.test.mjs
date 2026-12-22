// Who owns the page a picture is for: one that was replaced takes its pictures and their words with it, even where the
// new page has the same block, and a text the author has open on the canvas is never closed by a picture landing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { mount, picture, sources, START, url } from '../../test-support/picture-panel.mjs';
import { READY } from './picture-jobs.js';
import { replacedWords } from './picture-page.js';

test('a picture chosen for a page that was replaced never lands in the new one', async () => {
  for (const waits of [false, true]) {
    const i = mount(), line = i.window.document.body.appendChild(i.window.document.createElement('p'));
    line.id = 'reset-status';
    const at = await i.choose(picture(1), 'market.png');
    i.editor.readOnly = waits; // ready, and waiting for the save that replaces the page
    if (waits) await i.open(at);
    i.replace(structuredClone(START));
    line.textContent = 'The page is back.';
    i.editor.readOnly = false;
    if (!waits) await i.open(at);
    await setTimeout(300);
    assert.deepEqual([i.calls, line.textContent], [[], `The page is back. ${replacedWords('market.png')}`]);
    assert.equal(i.leave(), false);
    i.select('img');
    assert.equal(i.said(), '');
    await i.open(await i.choose(picture(2)));
    assert.deepEqual(sources(i), [url(picture(2))], 'one chosen for the new page lands');
  }
  const app = mount(), at = await app.choose(picture(1), 'market.png');
  app.replace(structuredClone(START));
  await app.open(at);
  assert.ok(app.window.document.body.textContent.includes(replacedWords('market.png')), 'an app says it in the panel');
});

test('during a save of an edit the picture goes in at once, with the words written for it', async () => {
  const i = mount(), at = await i.choose(picture(1));
  const reading = () => i.window.document.querySelector('[data-agility-unsaved=true]');
  assert.equal(reading()?.contains(i.field), true, 'not saved yet');
  i.editor.setAttribute('draft-saving', 'save');
  i.editor.readOnly = true;
  i.type('alt', 'A new boat');
  await i.open(at);
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'img', set: { src: url(picture(1)), alt: 'A new boat' } }]);
  assert.equal(reading(), null);
});

test('a page being replaced is waited for as long as it takes', async () => {
  const i = mount(), at = await i.choose(picture(1));
  let asked = 0;
  i.window.setTimeout = (/** @type {() => void} */ then) => { asked++; return globalThis.setTimeout(then, 1); };
  i.editor.setAttribute('draft-saving', 'load');
  i.editor.readOnly = true;
  await i.open(at);
  for (let n = 0; n < 400 && asked < 400; n++) await setTimeout(5); // 80 seconds, had they been real
  assert.ok(asked >= 400 && /Getting/.test(i.said()), `${asked}: ${i.said()}`);
  i.editor.readOnly = false;
  await setTimeout(50);
  assert.deepEqual(sources(i), [url(picture(1))]);
});

test('the words of a replaced page are not offered in the new one', async () => {
  const i = mount();
  await i.open(await i.choose(picture(1)));
  const after = [i.block(), START[1]];
  const offers = () => [...i.window.document.querySelectorAll('[data-slot=agility-picture-note] ui-button')]
    .filter((button) => !button.hasAttribute('disabled')).map((button) => button.getAttribute('aria-label'));
  assert.deepEqual(offers(), ['Use the old description', 'Keep caption', 'Remove caption']);
  i.replace(structuredClone(after));
  i.select('img');
  await setTimeout(5);
  assert.deepEqual(offers(), []);
});

test('a finished picture waits while the author has a text open on the canvas', async () => {
  for (const [name, value] of [['data-slot', 'agility-text'], ['data-agility-unsaved', 'false']]) {
    const i = mount(), box = i.window.document.createElement('div');
    box.setAttribute(name, value);
    const at = await i.choose(picture(1));
    i.editor.append(box);
    await i.open(at);
    await setTimeout(450);
    assert.deepEqual([i.tried, i.said()], [[], READY]);
    box.remove();
    await setTimeout(450);
    assert.deepEqual(sources(i), [url(picture(1))]);
  }
});
