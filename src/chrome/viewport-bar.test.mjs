import assert from 'node:assert/strict';
import { test } from 'node:test';
import { synthesizeCopyStressVariants } from '../core/copy-stress.js';
import { createViewportBar } from './viewport-bar.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
  dataset = {};
  style = {};
  text = '';
  textWrites = 0;
  title = '';

  constructor(localName) {
    super();
    this.localName = localName;
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }

  append(...children) { this.children.push(...children); }
  querySelector(tag) {
    for (const child of this.children) {
      const match = child.localName === tag ? child : child.querySelector(tag);
      if (match) return match;
    }
    return null;
  }

  get textContent() { return this.text; }
  set textContent(value) { this.text = value; this.textWrites++; }
}

class ValuePart extends Element {
  #value = null;
  items = [];

  get value() { return this.#value; }
  set value(value) { this.choose(value); }

  // Like BarkUI: request, then commit unless cancelled.
  choose(value, { commit = true } = {}) {
    const event = new CustomEvent('valuechange', { detail: { value }, cancelable: true });
    if (this.dispatchEvent(event) && commit) this.#value = value;
  }
}

const widths = [375, 430, 768, 1280, 1440];
const labels = ['Your own text', 'Text 40% longer', 'Headings 3× longer', 'Right-to-left text',
  'Long unbroken words', 'Missing values', 'Empty values'];
const modes = ['off', ...synthesizeCopyStressVariants({ type: 'section', id: 'preview', blocks: [] })
  .map(({ name }) => name)];

/**
 * @param {{ upgraded?: boolean, acceptStress?: (mode: import('./viewport-bar.js').StressMode,
 *   sync: ReturnType<typeof createViewportBar>['sync']) => void }} [options]
 */
function mount({ upgraded = true, acceptStress } = {}) {
  const createElement = (tag) => upgraded && (tag === 'ui-segmented-control' || tag === 'ui-select')
    ? new ValuePart(tag) : new Element(tag);
  class DOMParser {
    parseFromString(markup) {
      const body = new Element('body');
      const stack = [body];
      for (const [, tag, attrs, closing, text] of markup.matchAll(/<([\w-]+)([^>]*)>|<\/([\w-]+)>|([^<]+)/g)) {
        const parent = stack.at(-1);
        if (closing) {
          assert.equal(stack.pop().localName, closing);
        } else if (tag) {
          const child = createElement(tag);
          for (const [, name, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) child.setAttribute(name, value);
          parent.append(child);
          stack.push(child);
        } else if (text.trim()) {
          parent.textContent = text;
        }
      }
      assert.equal(stack.length, 1);
      return { body: { firstElementChild: body.children[0] } };
    }
  }
  const doc = {
    createElement,
    defaultView: { DOMParser },
    importNode: (node) => node,
  };
  const calls = [];
  const { bar, sync } = createViewportBar(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onWidthChange: (value) => calls.push(['width', value]),
    onToggleGuides: (value) => calls.push(['guides', value]),
    onStressChange: (value) => {
      calls.push(['stress', value]);
      acceptStress?.(value, sync);
    },
  });
  const root = /** @type {Element} */ (/** @type {unknown} */ (bar));
  const [, status, { children: [width, guides, field] }] = root.children;
  const [label, stress] = field.children;
  return {
    root, sync, calls, guides, field, label, status,
    width: /** @type {ValuePart} */ (width),
    stress: /** @type {ValuePart} */ (stress),
    guideSlot: guides.children[0],
  };
}

test('builds named BarkUI parts and all canonical choices with usable defaults', async () => {
  const { root, width, guides, guideSlot, field, label, stress, status, calls } = mount();
  assert.equal(root.dataset.slot, 'agility-viewport-bar');
  assert.equal(width.localName, 'ui-segmented-control');
  assert.equal(width.dataset.slot, 'segmented-control');
  assert.equal(width.getAttribute('aria-label'), 'Preview width');
  const [indicator, ...items] = width.children;
  assert.equal(indicator.localName, 'ui-segmented-control-indicator');
  assert.equal(indicator.dataset.slot, 'segmented-control-indicator');
  assert.deepEqual(
    items.map((item) => [item.localName, item.dataset.slot, item.getAttribute('value'), item.textContent]),
    widths.map((value) => ['ui-segmented-control-item', 'segmented-control-item', String(value), `${value} px`]),
  );

  assert.equal(guides.localName, 'ui-button');
  assert.equal(guides.getAttribute('aria-label'), 'Grid guides');
  assert.equal(guideSlot.dataset.slot, 'button');
  assert.equal(guideSlot.textContent, 'Grid guides');
  assert.equal(guides.hasAttribute('disabled'), false);
  assert.equal(guideSlot.getAttribute('aria-pressed'), 'false');
  assert.equal(guideSlot.hasAttribute('data-pressed'), false);

  assert.equal(field.localName, 'ui-field');
  assert.equal(field.getAttribute('data-slot'), 'field');
  assert.equal(label.localName, 'ui-field-label');
  assert.equal(label.getAttribute('data-slot'), 'field-label');
  assert.equal(label.textContent, 'Preview with');
  assert.equal(stress.localName, 'ui-select');
  assert.equal(stress.getAttribute('data-slot'), 'select');
  assert.equal(stress.getAttribute('aria-label'), 'Preview with');
  const [trigger] = stress.children;
  const [slot] = trigger.children;
  const [value] = slot.children;
  assert.equal(trigger.localName, 'ui-select-trigger');
  assert.equal(slot.localName, 'button');
  assert.equal(slot.getAttribute('data-slot'), 'select-trigger');
  assert.equal(slot.getAttribute('type'), 'button');
  assert.equal(value.localName, 'ui-select-value');
  assert.ok(label.getAttribute('id'));
  assert.ok(value.getAttribute('id'));
  assert.equal(slot.getAttribute('aria-labelledby'), `${label.getAttribute('id')} ${value.getAttribute('id')}`);
  assert.deepEqual(stress.items, modes.map((value, index) => ({ value, label: labels[index] })));

  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(width.value, '1280');
  assert.equal(stress.value, 'off');
  assert.equal(status.textContent, '1280 px · Wide');
  await Promise.resolve();
  assert.deepEqual(calls, []);
});

test('sets values before BarkUI upgrades the controls', () => {
  const { sync, width, stress, status } = mount({ upgraded: false });
  sync({ width: 375, showGuides: false, stress: 'missing' });
  assert.equal(width.getAttribute('value'), '375');
  assert.equal(stress.getAttribute('value'), 'missing');
  assert.equal(status.textContent, '375 px · Compact · Preview with missing values · Read-only');
});

test('sync updates selected values, the 768 px frame boundary, and the guide slot without callbacks', async () => {
  const { sync, width, guides, guideSlot, stress, status, calls } = mount();
  sync({ width: 767, showGuides: true, stress: 'rtl' });
  assert.equal(width.value, null);
  assert.equal(width.hasAttribute('value'), false);
  assert.equal(stress.value, 'rtl');
  assert.equal(status.textContent, '767 px · Compact · Preview with right-to-left text · Read-only');
  assert.equal(guideSlot.getAttribute('aria-pressed'), 'true');
  assert.equal(guideSlot.hasAttribute('data-pressed'), true);
  assert.equal(guideSlot.title, 'Hide grid guides');
  assert.equal(guides.hasAttribute('aria-pressed'), false);
  assert.equal(guides.hasAttribute('data-pressed'), false);

  sync({ width: 768, showGuides: false, stress: 'off' });
  assert.equal(width.value, '768');
  assert.equal(width.getAttribute('value'), '768');
  assert.equal(stress.value, 'off');
  assert.equal(guideSlot.getAttribute('aria-pressed'), 'false');
  assert.equal(guideSlot.hasAttribute('data-pressed'), false);
  assert.equal(guideSlot.title, 'Show grid guides');
  assert.equal(status.textContent, '768 px · Wide');
  const writes = status.textWrites;
  sync({ width: 768, showGuides: false, stress: 'off' });
  sync({ width: 768, showGuides: true, stress: 'off' });
  assert.equal(status.textWrites, writes);
  await Promise.resolve();
  assert.deepEqual(calls, []);
});

test('sync defaults omitted and invalid fields while keeping the last valid width', () => {
  const { sync, width, stress, guideSlot, status } = mount();
  const cases = /** @type {const} */ ([
    [430, { width: 768 }],
    [768, {}],
    [768, { width: NaN, showGuides: 'true', stress: 'toString' }],
  ]);
  for (const [previousWidth, state] of cases) {
    sync({ width: previousWidth, showGuides: true, stress: 'rtl' });
    sync(state);
    assert.equal(width.value, '768');
    assert.equal(stress.value, 'off');
    assert.equal(guideSlot.getAttribute('aria-pressed'), 'false');
    assert.equal(guideSlot.hasAttribute('data-pressed'), false);
    assert.equal(status.textContent, '768 px · Wide');
  }
});

test('requests each canonical width as a number and waits for host sync to announce it', async () => {
  const { sync, width, status, calls } = mount();
  const state = { width: 767, showGuides: false, stress: /** @type {const} */ ('off') };
  sync(state);
  for (const value of widths) {
    width.choose(String(value));
    await Promise.resolve();
    assert.match(status.textContent, new RegExp(`^${state.width} px`));
    state.width = value;
    sync(state);
    assert.match(status.textContent, new RegExp(`^${value} px`));
  }
  width.choose('1440');
  await Promise.resolve();
  assert.deepEqual(calls, widths.map((value) => ['width', value]));
});

test('requests the inverse of the last synced guide state on each activation', () => {
  const { sync, guideSlot, calls } = mount();
  guideSlot.dispatchEvent(new Event('click'));
  guideSlot.dispatchEvent(new Event('click'));
  assert.equal(guideSlot.getAttribute('aria-pressed'), 'false');
  sync({ width: 375, showGuides: true, stress: 'off' });
  guideSlot.dispatchEvent(new Event('click'));
  assert.equal(guideSlot.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(calls, [['guides', true], ['guides', true], ['guides', false]]);
});

test('requests each committed stress mode after dispatch, including turning it off', async () => {
  const { stress, status, calls } = mount({
    acceptStress: (mode, sync) => sync({ width: 430, showGuides: false, stress: mode }),
  });
  const selections = [...modes.slice(1), 'off'];
  for (const [index, mode] of selections.entries()) {
    const previous = stress.value;
    stress.addEventListener('valuechange', () => assert.equal(stress.value, previous), { once: true });
    stress.choose(mode);
    assert.equal(calls.length, index);
    await Promise.resolve();
    assert.deepEqual(calls.at(-1), ['stress', mode]);
    assert.equal(stress.value, mode);
    const suffix = mode === 'off' ? '' : ` · Preview with ${labels[index + 1].toLowerCase()} · Read-only`;
    assert.equal(status.textContent, `430 px · Compact${suffix}`);
  }
  assert.deepEqual(calls, selections.map((mode) => ['stress', mode]));
});

test('ignores unsupported, cancelled, uncommitted, and superseded choices', async () => {
  const { sync, width, stress, calls } = mount();
  for (const invalid of [430, '430.0', '430 ', '600', null]) {
    width.choose(invalid);
    await Promise.resolve();
  }
  for (const invalid of ['missing-fields', '__proto__', 'toString', 0, null]) {
    stress.choose(invalid);
    await Promise.resolve();
  }
  sync({ width: 1280, showGuides: false, stress: 'off' });
  stress.addEventListener('valuechange', (event) => event.preventDefault(), { once: true });
  stress.choose('empty');
  assert.equal(stress.value, 'off');
  stress.choose('empty', { commit: false });
  await Promise.resolve();
  assert.deepEqual(calls, []);

  width.choose('375');
  stress.choose('rtl');
  sync({ width: 430, showGuides: false, stress: 'missing' });
  await Promise.resolve();
  assert.deepEqual(calls, []);
  assert.equal(width.value, '430');
  assert.equal(stress.value, 'missing');
});
