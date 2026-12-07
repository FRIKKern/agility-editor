import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { auditUniversalA11y } from './a11y-audit.js';

/** @typedef {Parameters<typeof auditUniversalA11y>[1]} Options */

/** @type {NonNullable<Options>['schema']} */
const schema = {
  fields: [
    { name: 'contact.email', type: 'string', title: 'Email', required: true },
    { name: 'contact.code', type: 'string', title: 'Reference code', readonly: true },
  ],
};

const heading = (id, level, text = 'Explore the garden') => ({ id, type: 'heading', level, text });
const action = (id, properties = {}) => ({ id, type: 'action', text: 'Continue', ...properties });
const input = (id, properties = {}) => ({
  id, type: 'input', label: 'Email', binding: { field: 'contact.email' }, required: true, ...properties,
});

/** Each plant asserts the exact finding so an unrelated failure cannot satisfy it.
 * @param {Parameters<typeof auditUniversalA11y>[0]} doc @param {[string | null, string][]} expected
 * @param {Options} [opts]
 */
function expectIssues(doc, expected, opts) {
  const result = auditUniversalA11y(doc, opts);
  assert.equal(result.ok, expected.length === 0);
  assert.deepEqual(result.issues.map(({ blockId, code }) => [blockId, code]), expected);
  for (const { severity, message } of result.issues) {
    assert.equal(severity, 'error');
    assert.ok(message.trim());
  }
}

test('the standard section passes on web, mail, and tui', () => {
  const doc = createM1Page();
  for (const surface of /** @type {const} */ (['web', 'mail', 'tui'])) {
    assert.deepEqual(auditUniversalA11y(doc, { surface, requireH1: true }), { ok: true, surface, issues: [] });
  }
  assert.equal(auditUniversalA11y(doc).surface, 'web');
});

test('outline follows nested block order and can start at H2 in a fragment', () => {
  const doc = { blocks: [
    heading('start', 2),
    { id: 'details', type: 'section', blocks: [heading('nested', 3), heading('deeper', 4)] },
    heading('back', 2),
    { id: 'default', type: 'heading', content: 'Related topics' },
  ] };
  expectIssues(doc, []);
  expectIssues(doc, [[null, 'missing-h1']], { requireH1: true });
  expectIssues({ blocks: [action('send')] }, [[null, 'missing-h1']], { requireH1: true });
});

test('plants catch duplicate, misplaced, skipped, invalid, and empty headings', () => {
  expectIssues({ blocks: [heading('first', 1), heading('second', 1)] }, [['second', 'multiple-h1']]);
  expectIssues({ blocks: [heading('first', 2), heading('second', 1)] }, [['second', 'misplaced-h1']]);
  expectIssues({ blocks: [heading('first', 1), heading('second', 3)] }, [['second', 'skipped-heading-level']]);
  expectIssues({ blocks: [heading('first', 3)] }, [['first', 'skipped-heading-level']]);
  expectIssues({ blocks: [heading('bad', 2.5)] }, [['bad', 'invalid-heading-level']]);
  expectIssues({ blocks: [{ ...heading('empty', 1), heading: ' \u200B ' }] }, [['empty', 'empty-heading']]);
});

test('media can supply a description, nested alt text, or a live image binding', () => {
  const blocks = [
    { id: 'movie', type: 'video', description: 'A bee emerges from the hive.' },
    { id: 'figure', type: 'figure', child: { type: 'image', alt: 'Cross section of the hive' } },
    { id: 'cover', type: 'image', binding: { field: 'cover' } },
  ];
  const cover = { src: '/hive.png', alt: '蜂の巣' };
  expectIssues({ blocks, cover }, [], { surface: 'mail' });
});

test('plants catch missing alt, invisible text, generic placeholders, and source names', () => {
  const invalidAlt = [
    undefined, '  ', '\u200B', '…', 'A photo.', 'N/A', 'hive.png', '/hive.png', 'data:image/png,fixture',
  ];
  for (const alt of invalidAlt) {
    const doc = { blocks: [{ id: 'hive', type: 'figure', src: '/hive.png', alt, caption: 'Figure 1' }] };
    expectIssues(doc, [['hive', 'missing-alt']], { surface: 'tui' });
  }
});

test('plants inspect live bound copy even if standalone content would pass', () => {
  const doc = {
    title: '',
    cover: { src: '/hive.png', alt: '' },
    blocks: [
      { ...heading('title', 1), heading: 'Old title', binding: { field: 'title' } },
      { type: 'figure', id: 'cover', alt: 'Old cover', binding: { field: 'cover' } },
    ],
  };
  const before = structuredClone(doc);
  expectIssues(doc, [['cover', 'missing-alt'], ['title', 'empty-heading']]);
  assert.deepEqual(doc, before);
});

test('controls accept each name source and aligned positive tab stops', () => {
  const doc = { blocks: [
    { id: 'shape', type: 'paragraph', tabIndex: 1 },
    { id: 'apply', type: 'button', label: 'Apply', tabIndex: 1 },
    { id: 'visit', type: 'paragraph', role: 'link', ariaLabel: 'Visit the garden', tabindex: 2 },
    action('send'),
    action('disabled', { disabled: true, tabIndex: 1 }),
  ] };
  expectIssues(doc, []);
});

test('plants catch unlabelled controls, unreachable controls, and focus traps', () => {
  expectIssues({ blocks: [action('empty', { text: ' ', label: '\u200B' })] }, [['empty', 'unlabelled-control']]);
  for (const props of [{ tabIndex: -1 }, { keyboardReachable: false }, { focusable: false }]) {
    expectIssues({ blocks: [action('apply', props)] }, [['apply', 'keyboard-unreachable']]);
  }
  expectIssues({ blocks: [action('click', { tabIndex: '1' })] }, [['click', 'invalid-tab-index']]);
  const trapped = { id: 'region', type: 'section', focusTrap: true, blocks: [action('send')] };
  expectIssues({ blocks: [trapped] }, [['region', 'focus-trap']]);
  expectIssues({ focusTrap: true, blocks: [action('send')] }, [[null, 'focus-trap']]);
});

test('plants catch positive tab stops that jump ahead of positive or default stops', () => {
  const last = action('earliest-tab', { tabIndex: 1 });
  for (const properties of [{ tabIndex: 2 }, { tabIndex: 0 }, {}]) {
    const blocks = [action('first-in-doc', properties), { type: 'section', id: 'group', blocks: [last] }];
    expectIssues({ blocks }, [['earliest-tab', 'tab-order']], { surface: 'tui' });
  }
});

test('bound display and editable, required, and readonly inputs preserve their field semantics', () => {
  const doc = { blocks: [
    input('edit'),
    { id: 'code', type: 'input', ariaLabel: 'Reference code', readonly: true, binding: { field: 'contact.code' } },
    { id: 'display', type: 'field-bound', binding: { field: 'contact.email' } },
    { id: 'unbound', type: 'input', label: 'First name' },
  ] };
  expectIssues(doc, [], { schema });
});

test('plants catch invalid and absent binding keys', () => {
  const view = (binding) => ({ blocks: [{ id: 'field', type: 'field-bound', binding }] });
  for (const binding of [undefined, {}, { field: ' ' }, { field: 'contact.__proto__.email' }])
    expectIssues(view(binding), [['field', 'binding-path']]);
  expectIssues(view({ field: 'contact.missing' }), [['field', 'binding-field']], { schema });
});

test('plants catch lost labels, malformed flags, and mismatched field semantics', () => {
  /** @type {[Record<string, unknown>, string][]} */
  const planted = [
    [{ label: ' ', text: 'A prefilled value' }, 'unlabelled-bound-input'],
    [{ readonly: 'false' }, 'binding-readonly'],
    [{
      readOnly: true, readonly: false, required: false, binding: { field: 'contact.code' },
    }, 'binding-readonly'],
    [{ required: 'true' }, 'binding-required'],
    [{ required: false }, 'binding-required'],
    [{ readonly: true }, 'binding-required'],
    [{ required: false, binding: { field: 'contact.code' } }, 'binding-readonly'],
  ];
  for (const [properties, code] of planted) {
    expectIssues({ blocks: [input('edit', properties)] }, [['edit', code]], { schema });
  }
});

test('findings are sorted repeatably and the audit accepts frozen input', () => {
  const doc = Object.freeze({
    blocks: Object.freeze([
      Object.freeze(action('z', { text: ' ', tabIndex: -1 })),
      Object.freeze(heading('a', 4, '')),
    ]),
  });
  const opts = Object.freeze(/** @type {const} */ ({ surface: 'mail', requireH1: true }));
  expectIssues(doc, [
    [null, 'missing-h1'], ['a', 'empty-heading'], ['a', 'skipped-heading-level'],
    ['z', 'keyboard-unreachable'], ['z', 'unlabelled-control'],
  ], opts);
  assert.deepEqual(auditUniversalA11y(doc, opts), auditUniversalA11y(structuredClone(doc), { ...opts }));
});

test('empty and malformed input produces findings', () => {
  for (const doc of [null, {}, { blocks: [] }]) expectIssues(doc, [[null, 'invalid-blocks']]);
  expectIssues({ blocks: [null] }, [[null, 'invalid-block']]);
  expectIssues({ blocks: [{ id: 'section', type: 'section', blocks: true }] }, [['section', 'invalid-blocks']]);
});
