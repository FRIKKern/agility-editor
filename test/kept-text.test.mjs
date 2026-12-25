// Two open texts can stand below the words of one block: its own, and a new paragraph whose block was deleted.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { keepBlocks, staysOpen } from '../src/canvas/kept-text.js';

test('the text the author is in is not taken out by one that waits for an answer, and has the same place', () => {
  const block = (/** @type {string} */ id) => `<div data-slot="agility-block" data-block-id="${id}"><p></p></div>`;
  const doc = new JSDOM(`<main>${block('p1')}${block('p2')}</main>`).window.document;
  const canvas = /** @type {HTMLElement} */ (doc.querySelector('main'));
  const [own, below] = /** @type {HTMLElement[]} */ ([...canvas.children]);
  const nodes = [/** @type {HTMLElement} */ (own.cloneNode(true))];
  const [asked, open] = [own, below].map((node) => {
    const box = doc.createElement('textarea'), host = /** @type {HTMLElement} */ (node.firstElementChild);
    box.dataset.slot = 'agility-text';
    host.append(box);
    staysOpen(box, host, /** @type {any} */ ({ stays: () => true, below: () => 'p1' }), () => true);
    return box;
  });
  asked.dataset.asks = '';
  equal(keepBlocks(canvas, nodes, open), below);
  deepEqual([nodes[0] === below, below.contains(open)], [true, true]);
});
