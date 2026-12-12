import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { getShellProfile, planShellSwitch, SHELL_PROFILES } from './shell-profile.js';

test('the four shells specify authoring capabilities and Tier-1 previews', () => {
  assert.deepEqual(Object.keys(SHELL_PROFILES), ['page-builder', 'email-composer', 'tui-workspace', 'word-doc']);
  assert.deepEqual(getShellProfile('page-builder'), {
    id: 'page-builder',
    layoutMode: 'freeform-grid',
    allowedBlockKinds: [
      'section', 'heading', 'paragraph', 'figure', 'image', 'action', 'quote', 'callout', 'cards',
      'text', 'rich-text', 'link', 'button', 'list', 'table', 'form',
    ],
    capabilities: { inspector: true, fieldBinding: true, inlineNewField: true },
    previewTargets: ['web', 'email', 'tui'],
  });
  assert.deepEqual(getShellProfile('email-composer'), {
    id: 'email-composer',
    layoutMode: 'linear-flow',
    allowedBlockKinds: [
      'section', 'heading', 'paragraph', 'text', 'rich-text', 'quote', 'figure', 'image',
      'action', 'link', 'button', 'callout',
    ],
    capabilities: { inspector: true, fieldBinding: true, inlineNewField: false },
    previewTargets: ['email'],
  });
  assert.deepEqual(getShellProfile('tui-workspace'), {
    id: 'tui-workspace',
    layoutMode: 'cell-grid',
    allowedBlockKinds: [
      'section', 'heading', 'paragraph', 'text', 'rich-text', 'quote', 'figure', 'image',
      'action', 'link', 'button', 'callout', 'list',
    ],
    capabilities: { inspector: true, fieldBinding: true, inlineNewField: true },
    previewTargets: ['tui'],
  });
  assert.deepEqual(getShellProfile('word-doc'), {
    id: 'word-doc',
    layoutMode: 'linear-flow',
    allowedBlockKinds: [
      'section', 'heading', 'paragraph', 'text', 'rich-text', 'quote', 'figure', 'image', 'list', 'table',
    ],
    capabilities: { inspector: false, fieldBinding: false, inlineNewField: false },
    previewTargets: ['web'],
  });
});

test('profiles are deeply immutable and only own registry keys resolve', () => {
  assert.ok(Object.isFrozen(SHELL_PROFILES));
  for (const profile of Object.values(SHELL_PROFILES)) {
    assert.equal(getShellProfile(profile.id), profile);
    assert.ok(Object.isFrozen(profile));
    assert.ok(Object.isFrozen(profile.allowedBlockKinds));
    assert.ok(Object.isFrozen(profile.capabilities));
    assert.ok(Object.isFrozen(profile.previewTargets));
    assert.equal(new Set(profile.allowedBlockKinds).size, profile.allowedBlockKinds.length);
  }
  const unexpected = ['constructor', '__proto__', 'PAGE-BUILDER', 'word', 'docx', '', null, ['page-builder']];
  for (const id of unexpected) assert.throws(() => getShellProfile(id), RangeError);
  // @ts-expect-error Unsupported inputs are also rejected at runtime through the planner.
  assert.throws(() => planShellSwitch({ blocks: [] }, 'constructor', 'page-builder'), RangeError);
  // @ts-expect-error A surface is not a shell ID.
  assert.throws(() => planShellSwitch({ blocks: [] }, 'page-builder', 'web'), RangeError);
});

test('every shell pair has a deterministic plan and only layout-mode changes need a projection', () => {
  const doc = Object.freeze({ blocks: Object.freeze([Object.freeze({ id: 'intro', type: 'heading' })]) });
  const strategies = {
    'page-builder': 'section-frames', 'email-composer': 'reading-order',
    'tui-workspace': 'terminal-cells', 'word-doc': 'reading-order',
  };
  for (const from of Object.values(SHELL_PROFILES)) {
    for (const to of Object.values(SHELL_PROFILES)) {
      const plan = planShellSwitch(doc, from.id, to.id);
      assert.equal(plan.doc, doc);
      assert.equal(plan.from, from);
      assert.equal(plan.to, to);
      assert.deepEqual(plan.warnings, []);
      assert.deepEqual(plan.adaptations, from.layoutMode === to.layoutMode ? [] : [{
        kind: 'layout-projection', from: from.layoutMode, to: to.layoutMode, strategy: strategies[to.id],
      }]);
      assert.deepEqual(planShellSwitch(doc, from.id, to.id), plan);
    }
  }
});

test('switches preserve the complete canonical document, bindings, placement, and reading order', () => {
  const section = createM1Page();
  const [heading, paragraph, figure, action] = section.blocks;
  heading.binding = { field: 'title', mode: 'text', fallback: 'Untitled' };
  paragraph.content = { blocks: [{ type: 'span', text: 'Embedded rich text' }], marks: ['emphasis'] };
  figure.binding = { field: 'hero.image', mode: 'media', fallback: '/placeholder.png' };
  action.binding = { field: 'destination', mode: 'link', fallback: '#s1' };
  section.blocks.push({ id: 'cards', type: 'cards', items: [{ title: 'More', body: { text: 'Details' } }] });
  section.layout.relations.push({ rel: 'lead', block: heading.id });
  section.layout.frames.wide.places.h1.z = 2;
  section.layout.frames.wide.places.img.area = [1, 14, 5, 22];
  const doc = {
    id: 'sample',
    blocks: [section],
    schema: { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title' }] },
    values: { title: 'An authored title', hero: { image: '/hero.png' }, destination: '#main' },
    metadata: { revision: '7', tags: ['draft'] },
  };
  const snapshot = structuredClone(doc);

  /** @type {import('./shell-profile.js').ShellId[]} */
  const route = ['page-builder', 'email-composer', 'tui-workspace', 'word-doc', 'page-builder'];
  let current = doc;
  for (let i = 1; i < route.length; i++) {
    const plan = planShellSwitch(current, route[i - 1], route[i]);
    assert.equal(plan.doc, doc);
    assert.deepEqual(plan.doc, snapshot);
    current = plan.doc;
    if (route[i] === 'page-builder') assert.deepEqual(plan.warnings, []);
  }
});

test('warnings identify unsupported blocks and bindings in destination reading order', () => {
  const doc = {
    blocks: [{
      id: 's1', type: 'section', blocks: [
        { id: 'hero', type: 'heading', binding: { field: 'title', fallback: 'Title' } },
        {
          id: 'group', type: 'legacy-group', binding: { field: 'group' }, blocks: [
            { id: 'summary', type: 'paragraph', binding: { field: 'summary' } },
            { id: 'legacy', type: 'legacy-widget', content: { value: 23 } },
          ],
        },
        { id: 'cta', type: 'action', binding: { field: 'url' } },
        { id: 'ending', type: 'quote', text: 'Done' },
      ],
    }],
  };
  const base = 'doc.blocks[0].blocks';
  const warningRefs = (/** @type {ReturnType<typeof planShellSwitch>} */ plan) => (
    plan.warnings.map(({ code, path, blockId, blockKind }) => [code, path, blockId, blockKind])
  );
  const legacy = [
    ['block-kind-unavailable', `${base}[1]`, 'group', 'legacy-group'],
    ['binding-read-only', `${base}[1].binding`, 'group', 'legacy-group'],
    ['binding-read-only', `${base}[1].blocks[0].binding`, 'summary', 'paragraph'],
    ['block-kind-unavailable', `${base}[1].blocks[1]`, 'legacy', 'legacy-widget'],
  ];
  const mail = planShellSwitch(doc, 'page-builder', 'email-composer');
  assert.deepEqual(warningRefs(mail), legacy);
  assert.ok(mail.warnings.every(({ message }) => message.length > 0));
  assert.deepEqual(warningRefs(planShellSwitch(doc, 'email-composer', 'email-composer')), legacy);
  const word = planShellSwitch(doc, 'email-composer', 'word-doc');
  assert.deepEqual(word.adaptations, []);
  assert.deepEqual(warningRefs(word), [
    ['binding-read-only', `${base}[0].binding`, 'hero', 'heading'],
    ...legacy,
    ['block-kind-unavailable', `${base}[2]`, 'cta', 'action'],
    ['binding-read-only', `${base}[2].binding`, 'cta', 'action'],
  ]);
});

test('standalone and legacy sections report stable paths without normalizing the input', () => {
  const section = Object.freeze({
    id: 'section',
    blocks: Object.freeze([Object.freeze({ id: 'cards', type: 'cards' })]),
  });
  const standalone = Object.freeze({ ...section, type: 'section' });
  const legacy = Object.freeze({ sections: Object.freeze([section]) });
  const soloPlan = planShellSwitch(standalone, 'page-builder', 'tui-workspace');
  const legacyPlan = planShellSwitch(legacy, 'page-builder', 'tui-workspace');
  assert.equal(soloPlan.doc, standalone);
  assert.equal(legacyPlan.doc, legacy);
  assert.equal(Object.hasOwn(section, 'type'), false);
  assert.deepEqual(soloPlan.warnings.map(({ path }) => path), ['doc.blocks[0]']);
  assert.deepEqual(legacyPlan.warnings.map(({ path }) => path), ['doc.sections[0].blocks[0]']);
});

test('empty documents can switch and malformed document structure fails explicitly', () => {
  assert.deepEqual(planShellSwitch({ blocks: [] }, 'page-builder', 'word-doc').warnings, []);
  assert.deepEqual(planShellSwitch({ sections: [] }, 'page-builder', 'word-doc').warnings, []);
  for (const invalid of [null, [], {}, { blocks: [], sections: [] }, { blocks: {} }, { blocks: [null] },
    { blocks: [{ id: 'x' }] }, { blocks: [{ type: 'heading' }] }, { blocks: [{ id: 's', type: 'section' }] },
  ]) {
    assert.throws(() => planShellSwitch(invalid, 'page-builder', 'word-doc'), TypeError);
  }
});
