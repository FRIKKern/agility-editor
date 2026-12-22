import assert from 'node:assert/strict';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

export function keyboard(el) {
  el.focusBlock('h1');
  const node = () => el.querySelector('[data-block-id="h1"]');
  return {
    node,
    key: (key, props = {}) => dispatchFrom(node(), 'keydown', { key, ...props }).defaultPrevented,
    press: direction => dispatchFrom(node(), 'keydown', { key: 'Arrow' + direction, altKey: true }).defaultPrevented,
    release: () => dispatchFrom(node(), 'keyup', { key: 'Alt', altKey: false }),
    area: () => node().getAttribute('data-area'),
    message: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '',
  };
}

export async function saving(t, failAt = 0, hold = 1) {
  const { editor, initial, fetch } = standaloneFixture(t);
  initial.section = startPage();
  const { el, details } = mount({ frame: 'wide' }, initial.section);
  for (const key of ['section', 'rev', 'readOnly']) {
    Object.defineProperty(editor, key, { get: () => el[key], set: value => { el[key] = value; } });
  }
  for (const name of ['toggleAttribute', 'setAttribute', 'removeAttribute', 'getAttribute', 'hasAttribute']) {
    editor[name] = el[name].bind(el);
  }
  el.addEventListener('bp-agility:ops', () => editor.dispatchEvent(new Event('bp-agility:ops')));
  await bootStandalone(editor);
  const puts = [];
  let finish;
  fetch.mock.mockImplementation(async (path, options) => {
    assert.equal(path, '/api/draft');
    assert.equal(options.method, 'PUT');
    const body = JSON.parse(options.body);
    puts.push(body);
    if (puts.length === hold) await new Promise(resolve => { finish = resolve; });
    if (puts.length === failAt) return Response.json({ error: 'Failed', message: 'Disk full' }, { status: 500 });
    return Response.json({ section: body.section, rev: String(puts.length + 1) });
  });
  return { el, details, page: initial.section, puts, finish: () => finish(), ...keyboard(el) };
}

export function core(page = startPage(), hold = 1, decline = 0) {
  const { el, details } = mount({ frame: 'wide', contract: '0.2' }, page);
  const calls = [];
  let finish;
  el.accept = async (ops, fence) => {
    calls.push({ ops, fence });
    if (calls.length === hold) await new Promise(resolve => { finish = resolve; });
    if (calls.length === decline) throw { body: { error: { message: 'Declined write ' + decline } } };
    return { rev: String(calls.length + 1), field_revs: {} };
  };
  return { el, details, page, calls, finish: () => finish(), ...keyboard(el) };
}
