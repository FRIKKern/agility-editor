import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { authorActs } from './author-acts.js';
import { mount } from './embed-harness.mjs';

// The editor hears the author's presses and keys on the whole page, so it has to let go of the page when it leaves.

const ACTS = ['pointerdown', 'pointerup', 'click', 'keydown'];
const heard = (/** @type {any} */ win) => ACTS.map((type) => getEventListeners(win, type).length);

test('an editor taken down hears no press or key on the page, and one put back hears each once', () => {
  const { el, doc } = mount(), win = doc.defaultView;
  // The line of what is said (chrome/said-place.js) hears a press down and a key too, once each.
  const open = [2, 1, 1, 2];
  assert.deepEqual(heard(win), open, 'on the page');
  for (const time of ['first', 'second']) {
    el.remove();
    el.disconnectedCallback();
    assert.deepEqual(heard(win), [0, 0, 0, 0], `taken down, the ${time} time`);
    doc.body.append(/** @type {any} */ (el));
    el.connectedCallback();
    assert.deepEqual(heard(win), open, `put back, the ${time} time`);
  }
});

test('an editor moved to another page hears the author there, and no longer on the page it left', () => {
  const [from, to] = [new EventTarget(), new EventTarget()];
  const on = (/** @type {EventTarget} */ win) => /** @type {any} */ ({ ownerDocument: { defaultView: win } });
  const acts = authorActs();
  acts.listen(on(from));
  from.dispatchEvent(new Event('keydown'));
  assert.equal(acts.byAuthor(), true);
  acts.listen(on(to));
  assert.deepEqual([heard(from), heard(to)], [[0, 0, 0, 0], [1, 1, 1, 1]]);
  assert.equal(acts.byAuthor(), false, 'a key on the page it left counts no more');
  from.dispatchEvent(new Event('keydown'));
  assert.equal(acts.byAuthor(), false);
  to.dispatchEvent(new Event('keydown'));
  assert.equal(acts.byAuthor(), true);
  acts.listen(null);
  assert.deepEqual([heard(to), acts.byAuthor()], [[0, 0, 0, 0], false]);
});
