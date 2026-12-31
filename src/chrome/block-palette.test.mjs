import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate, listBlockTemplates } from '../core/block-templates.js';
import { validateBindings } from '../model/binding.js';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { createBlockPalette } from './block-palette.js';

class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  dataset = {};
  disabled = false;
  hidden = false;
  textContent = '';
  type = '';
  value = '';

  /** @param {string} tag */
  constructor(tag) {
    super();
    this.tag = tag;
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }

  toggleAttribute(name, present) {
    if (present) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }

  /** @param {MockElement[]} nodes */
  append(...nodes) { this.children.push(...nodes); }

  /** @param {MockElement[]} nodes */
  prepend(...nodes) { this.children.unshift(...nodes); }

  /** @returns {MockElement[]} */
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
}

function mount() {
  const doc = {
    createElement: (tag) => new MockElement(tag),
    createElementNS(namespace, tag) {
      assert.equal(namespace, tag === 'input' ? 'http://www.w3.org/1999/xhtml' : 'http://www.w3.org/2000/svg');
      return new MockElement(tag);
    },
  };
  /** @type {ReturnType<typeof instantiateTemplate>[]} */ const plans = [];
  const palette = createBlockPalette(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onInsert: (plan) => plans.push(plan),
  });
  const panel = /** @type {MockElement} */ (/** @type {unknown} */ (palette.panel));
  const [field, status, basics, side, layouts] = panel.children;
  const [label, host] = field.children;
  const [input] = host.children;
  const groups = [basics, side, layouts];
  const items = () => groups.flatMap((group) => group.children.at(-1).children);
  /** @param {string} id */
  const button = (id) => items().find((item) => item.dataset.templateId === id).children.at(-1);
  return {
    panel, field, groups, status, label, host, input, button, plans, sync: palette.sync,
    visible: () => items().filter(({ hidden }) => !hidden).map((item) => item.dataset.templateId),
    press: (id) => button(id).children[0].dispatchEvent(new Event('click')),
    filter(value) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    },
  };
}

function emptySection() {
  const section = createM1Page();
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  return section;
}

const catalog = listBlockTemplates();
const templateIds = catalog.map(({ id }) => id);

test('renders the catalog in order with named BarkUI controls and a slotted search input', () => {
  const palette = mount();
  const { panel, field, groups, label, host, input, status } = palette;
  assert.equal(panel.dataset.slot, 'agility-block-palette');
  assert.equal(panel.getAttribute('aria-label'), 'Block palette');
  assert.equal(field.tag, 'ui-field');
  assert.equal(field.dataset.slot, 'field');
  assert.equal(label.tag, 'ui-field-label');
  assert.equal(label.dataset.slot, 'field-label');
  assert.equal(label.textContent, 'Filter blocks');
  assert.equal(host.tag, 'ui-input');
  assert.equal(host.dataset.slot, undefined);
  assert.equal(host.getAttribute('aria-label'), label.textContent);
  assert.equal(input.tag, 'input');
  assert.equal(input.type, 'search');
  assert.equal(input.dataset.slot, 'input');
  assert.equal(input.getAttribute('aria-label'), label.textContent);
  assert.deepEqual(panel.descendants().filter(({ tag }) => ['input', 'button', 'select', 'textarea'].includes(tag)),
    [input]);
  assert.equal(status.getAttribute('role'), 'status');
  assert.deepEqual(palette.visible(), templateIds);
  const layouts = groups[2].children[1].children;
  assert.deepEqual(layouts.map((item) => item.dataset.templateId), templateIds.slice(7));
  for (const item of layouts) {
    const template = catalog.find(({ id }) => id === item.dataset.templateId);
    const isFormGroup = template.id === 'form-group';
    const { title } = template;
    const [heading, summary, add] = item.children;
    assert.equal(item.tag, 'li');
    assert.equal(heading.tag, 'h4');
    assert.equal(heading.textContent, title);
    assert.equal(summary.tag, 'p');
    assert.ok(summary.textContent.trim());
    if (isFormGroup) assert.equal(summary.textContent, 'A form with an editable title and instructions.');
    assert.equal(add.tag, 'ui-button');
    assert.equal(add.getAttribute('aria-label'), `Add ${title}`);
    assert.equal(add.children[0].dataset.slot, 'button');
    assert.equal(add.children[0].textContent, `Add ${title}`);
  }
});

test('filters live by title, category, and description while retaining the controls across syncs', () => {
  const palette = mount();
  const section = emptySection();
  palette.sync({ section, frame: 'wide' });
  const add = palette.button('split-feature');
  palette.filter('  SpLiT   FEATURE ');
  assert.deepEqual(palette.visible(), ['split-feature']);
  palette.filter('hiGHlights');
  assert.deepEqual(palette.visible(), ['callout-card']);
  palette.filter('opening text');
  assert.deepEqual(palette.visible(), ['hero']);
  palette.filter('forms instructions');
  assert.deepEqual(palette.visible(), ['form-group']);
  palette.sync({ section, frame: 'compact' });
  assert.equal(palette.input.value, 'forms instructions');
  assert.strictEqual(palette.button('split-feature'), add);
  assert.deepEqual(palette.visible(), ['form-group']);
  palette.filter('   ');
  assert.deepEqual(palette.visible(), templateIds);
  assert.equal(palette.status.textContent, '');
});

test('announces no matches, refuses hidden actions, and recovers when the filter is cleared', () => {
  const palette = mount();
  palette.sync({ section: emptySection(), frame: 'wide' });
  palette.filter('unmatched search');
  assert.deepEqual(palette.visible(), []);
  assert.deepEqual(palette.groups.map(({ hidden }) => hidden), [true, true, true]);
  assert.equal(palette.status.textContent, 'No block matches that. Clear the filter to see every block.');
  palette.press('hero');
  assert.deepEqual(palette.plans, []);
  palette.filter('');
  assert.deepEqual(palette.groups.map(({ hidden }) => hidden), [false, false, false]);
  assert.deepEqual(palette.visible(), templateIds);
  assert.equal(palette.status.textContent, '');
  palette.press('hero');
  assert.equal(palette.plans.length, 1);
});

test('keeps filtering available and explains when Add actions are disabled', () => {
  const palette = mount();
  const section = emptySection();
  const assertAddDisabled = (disabled) => {
    assert.equal(palette.input.disabled, false);
    for (const id of templateIds) {
      const add = palette.button(id);
      assert.equal(add.hasAttribute('disabled'), disabled);
      assert.equal(add.children[0].hasAttribute('data-disabled'), disabled);
    }
  };
  assertAddDisabled(true);
  assert.equal(palette.status.textContent, 'Select a section to add blocks.');
  palette.filter('form group');
  assert.deepEqual(palette.visible(), ['form-group']);
  assert.equal(palette.status.textContent, 'Select a section to add blocks.');
  palette.press('form-group');
  palette.filter('');
  palette.press('hero');
  palette.sync({ section, frame: 'wide' });
  assertAddDisabled(false);
  assert.equal(palette.status.textContent, '');
  palette.sync({ section, frame: 'wide', readOnly: true });
  assertAddDisabled(true);
  assert.equal(palette.status.textContent, 'Read-only. Blocks cannot be added.');
  palette.press('hero');
  palette.filter('unmatched search');
  assert.deepEqual(palette.visible(), []);
  assert.equal(palette.status.textContent,
    'Read-only. Blocks cannot be added. No block matches that. Clear the filter to see every block.');
  palette.filter('highlights');
  assert.deepEqual(palette.visible(), ['callout-card']);
  assert.equal(palette.status.textContent, 'Read-only. Blocks cannot be added.');
  palette.press('callout-card');
  palette.filter('');
  palette.sync({ section: null, frame: 'wide' });
  assertAddDisabled(true);
  assert.equal(palette.status.textContent, 'Select a section to add blocks.');
  palette.press('hero');
  assert.deepEqual(palette.plans, []);
  palette.sync({ section, frame: 'wide' });
  assertAddDisabled(false);
  assert.equal(palette.status.textContent, '');
  palette.press('hero');
  assert.equal(palette.plans.length, 1);
});

test('shows the read-only message and keeps filtering available without a section', () => {
  const palette = mount();
  palette.sync({ section: null, readOnly: true });
  assert.equal(palette.status.textContent, 'Read-only. Blocks cannot be added.');
  assert.equal(palette.input.disabled, false);
  for (const id of templateIds) assert.equal(palette.button(id).hasAttribute('disabled'), true);

  palette.filter('highlights');
  assert.deepEqual(palette.visible(), ['callout-card']);
  assert.equal(palette.status.textContent, 'Read-only. Blocks cannot be added.');
});

test('each Add control forwards the complete core plan for its template', () => {
  const palette = mount();
  const section = emptySection();
  const original = structuredClone(section);
  palette.sync({ section, frame: 'compact' });
  for (const id of templateIds) {
    palette.press(id);
    const plan = palette.plans.at(-1);
    assert.deepEqual(plan, instantiateTemplate(id, {
      section, doc: {}, schema: { type: 'page', fields: [] },
    }, { frame: 'compact' }));
    assert.strictEqual(plan.inverse.section, section);
    assert.deepEqual(validateSection(plan.state.section), []);
  }
  assert.equal(palette.plans.length, templateIds.length);
  assert.deepEqual(section, original);
});

test('plans against the latest committed section, document fields, and frame', () => {
  const palette = mount();
  const section = emptySection();
  const name = 'form-group-form-1';
  const doc = { [name]: 'Existing title' };
  /** @type {import('../model/binding.js').DocSchema} */
  const schema = { type: 'page', fields: [{ name, type: 'string', title: 'Existing title' }] };
  palette.sync({ section, doc, schema });
  palette.press('form-group');
  const first = palette.plans[0];
  assert.equal(first.frame, 'wide');
  assert.strictEqual(first.inverse.doc, doc);
  assert.strictEqual(first.inverse.schema, schema);
  assert.deepEqual(first.state.doc, doc);
  assert.deepEqual(first.state.schema, schema, 'the form adds no field');
  assert.deepEqual(first.blockIds, ['form-group-form-2'], 'its id is minted clear of the field names');
  assert.deepEqual(validateBindings(first.state.section, first.state.doc, first.state.schema), []);

  palette.sync({ ...first.state, frame: 'compact' });
  palette.press('form-group');
  const second = palette.plans[1];
  assert.equal(second.frame, 'compact');
  assert.strictEqual(second.inverse.section, first.state.section);
  assert.deepEqual(second.state.section.blocks.map(({ id }) => id), [...first.blockIds, ...second.blockIds]);
  assert.deepEqual(validateSection(second.state.section), []);
});

test('reports a core placement refusal without dispatching an insertion and clears it after sync', () => {
  const palette = mount();
  const section = emptySection();
  section.layout.frames.compact.cols = 4;
  assert.deepEqual(validateSection(section), []);
  palette.sync({ section, frame: 'compact' });
  palette.press('hero');
  assert.deepEqual(palette.plans, []);
  assert.equal(palette.status.textContent, 'Could not add Hero to this section.');
  assert.equal(section.blocks.length, 0);
  palette.sync({ section: emptySection(), frame: 'compact' });
  assert.equal(palette.status.textContent, '');
  palette.press('hero');
  assert.equal(palette.plans.length, 1);
});
