// What the strip at the window's top holds: + Block always, then Undo and Redo, then Check page, as there is room.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { pinnedRoom } from '../src/chrome/pinned-room.js';
import { fitTools, mountPinnedTools } from '../src/chrome/pinned-tools.js';

test('the controls that fit are held, most needed first, with 16 px or at least 8 px to the edges', () => {
  deepEqual(fitTools(1440, [84, 98, 112]), { count: 3, edge: 16 });
  deepEqual(fitTools(342, [84, 98, 112]), { count: 3, edge: 16 });
  deepEqual(fitTools(341, [84, 98, 112]), { count: 3, edge: 8 });
  deepEqual(fitTools(320, [84, 98, 112]), { count: 2, edge: 16 });
  deepEqual(fitTools(150, [84, 98, 112]), { count: 1, edge: 16 });
  deepEqual(fitTools(90, [84, 98, 112]), { count: 0, edge: 0 });
});

test('a page without its controls, or without a layout, has no strip and keeps no room', () => {
  const { window } = new JSDOM('<main><bp-agility></bp-agility></main>');
  const doc = window.document;
  mountPinnedTools({ doc, editor: /** @type {HTMLElement} */ (doc.querySelector('bp-agility')) });
  equal(doc.querySelector('[data-slot=agility-pinned-bar]'), null);
  equal(pinnedRoom(doc), 0);
  equal(pinnedRoom(/** @type {any} */ ({})), 0);
});
