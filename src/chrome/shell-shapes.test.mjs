import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { test } from 'node:test';
import { SHELL_SHAPES, shapeFromSearch } from './shell-shapes.js';

test('each shape names existing chrome modules', () => {
  for (const [id, shape] of Object.entries(SHELL_SHAPES)) {
    assert.ok(shape.panels.length, id);
    for (const panel of shape.panels) {
      assert.match(panel, /^[a-z]+(?:-[a-z]+)*$/);
      const moduleUrl = new URL(`./${panel}.js`, import.meta.url);
      assert.ok(statSync(moduleUrl, { throwIfNoEntry: false })?.isFile(), `${id}: ${panel}.js`);
    }
  }
});

test('each shape has a primary surface and matching frame choices', () => {
  const { page, email, terminal } = SHELL_SHAPES;
  assert.equal(page.primarySurface, 'web');
  assert.deepEqual(page.surfaces, ['web', 'email', 'tui']);
  assert.deepEqual(page.frames, ['wide', 'compact']);
  assert.equal(page.defaultFrame, 'wide');
  for (const panel of ['block-inspector', 'binding-panel', 'history-panel', 'viewport-bar']) {
    assert.ok(page.panels.includes(panel), panel);
  }

  assert.equal(email.primarySurface, 'email');
  assert.deepEqual(email.surfaces, ['email']);
  assert.deepEqual(email.frames, ['desktop', 'mobile']);
  assert.equal(email.defaultFrame, 'desktop');
  assert.ok(email.panels.includes('mail-preview-panel'));

  assert.equal(terminal.primarySurface, 'tui');
  assert.deepEqual(terminal.surfaces, ['tui']);
  assert.deepEqual(terminal.frames, [80, 100, 120]);
  assert.equal(terminal.defaultFrame, 80);
  assert.ok(terminal.panels.includes('tui-preview-panel'));
});

test('the table, shape entries and their lists are frozen', () => {
  assert.ok(Object.isFrozen(SHELL_SHAPES));
  for (const shape of Object.values(SHELL_SHAPES)) {
    assert.ok(Object.isFrozen(shape));
    assert.ok(Object.isFrozen(shape.surfaces));
    assert.ok(Object.isFrozen(shape.panels));
    assert.ok(Object.isFrozen(shape.frames));
  }
});

test('shapeFromSearch resolves a single known shape', () => {
  for (const [id, shape] of Object.entries(SHELL_SHAPES)) {
    assert.equal(shapeFromSearch(`?other=1&shape=${id}`), shape);
  }
  assert.equal(shapeFromSearch('?%73hape=%65mail'), SHELL_SHAPES.email);
});

test('shapeFromSearch falls back to page for absent, empty, unknown or duplicate shapes', () => {
  for (const search of [
    '', '?other=email', '?shape', '?shape=', '?shape=word', '?shape=constructor', '?shape=__proto__',
    '?shape=%E0%A4%A', '?shape=email&shape=terminal', '?shape=email&shape=email',
    '?shape=email&%73hape=', undefined, null, Symbol('shape'), Object.create(null),
  ]) {
    assert.equal(shapeFromSearch(search), SHELL_SHAPES.page);
  }
});
