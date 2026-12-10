// The canvas says a block's type before its words, and only once: the type leads the accessible name and the role
// description is the plain word "block". Chrome speaks a focused group as "<name>, <role>, <description>".
import { deepEqual } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { renderCanvas } from './grid.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('every canvas block is named type first, words cut short, with "block" as its role', () => {
  const { document } = new JSDOM('<!doctype html><main></main>').window;
  const canvas = document.createElement('div');
  document.querySelector('main').append(canvas);
  renderCanvas(canvas, createM1Page(), 'wide', { selected: ['h1'], lifted: null });
  const said = [...canvas.querySelectorAll('[data-slot=agility-block]')].map((node) =>
    [node.getAttribute('role'), node.getAttribute('aria-label'), node.getAttribute('aria-roledescription')]);
  deepEqual(said, [
    ['group', 'Heading: Hero', 'block'],
    ['group', 'Paragraph: Start with a shape. See how it fits on a wide…', 'block'],
    ['group', 'Image: Figure', 'block'],
    ['group', 'Action: Return to the top', 'block'],
  ]);
});
