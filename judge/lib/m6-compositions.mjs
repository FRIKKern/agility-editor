// M6.4's fixed compositions, judged from outside src/ (synthetic). VALID are declarative compositions a third party
// might ship, built only from the catalogue's block types (src/core/block-findings.js TYPES); every type appears.
// HOSTILE each break one admission rule, or are not plain data at all; the second field is the finding code.
// BYPASS lists option objects a caller might pass to switch a rule off: admission must take none of them.

/** @param {string} key @param {Record<string, unknown>} block @param {number[]} wide */
const member = (key, block, wide) => ({ key, block, wide });

/** @type {Record<string, any>[]} */
export const VALID = [
  { id: 'quote-card', title: 'Quote card', members: [
    member('quote', { type: 'quote', text: 'Shapes are kind to small screens.', attribution: '' }, [1, 1, 2, 15]),
    member('source', { type: 'action', label: 'Read the source', href: '/notes' }, [2, 1, 3, 9]),
  ] },
  { id: 'feature-trio', title: 'Feature trio', priority: 'high', members: ['one', 'two', 'three'].map((key, i) =>
    member(key, { type: 'callout', title: '', text: `Feature ${key}.` }, [1, 1 + i * 8, 2, 9 + i * 8])) },
  { id: 'media-split', title: 'Media split', members: [
    member('title', { type: 'heading', heading: 'Media split', level: 2 }, [1, 1, 2, 11]),
    member('body', { type: 'paragraph', text: 'Words beside a picture.' }, [2, 1, 3, 11]),
    member('media', { type: 'figure', caption: '', tone: 'quiet' }, [1, 12, 4, 23]),
  ] },
  { id: 'faq-list', title: 'Questions', group: 'basics', members: [
    member('items', { type: 'list', items: ['Who is it for?', 'What does it cost?'] }, [1, 1, 2, 17]),
  ] },
  { id: 'call-strip', title: 'Call to action', members: [
    member('title', { type: 'heading', heading: 'Ready to start?', level: 2 }, [1, 1, 2, 13]),
    member('go', { type: 'action', label: 'Start now', href: 'https://example.com/start' }, [1, 14, 2, 21]),
  ] },
  { id: 'contact-form', title: 'Contact form', members: [
    member('form', { type: 'form', kind: 'questionnaire', title: 'Write to us' }, [1, 1, 2, 17]),
  ] },
  { id: 'metric-pair', title: 'Metric pair', members: [
    member('left', { type: 'callout', tone: 'metric', title: '42', text: 'Shapes drawn' }, [1, 1, 2, 8]),
    member('right', { type: 'callout', tone: 'metric', title: '7', text: 'Screens tested' }, [1, 8, 2, 15]),
  ] },
  { id: 'story-grid', title: 'Story grid', members: Array.from({ length: 12 }, (_, i) =>
    member(`part${'abcdefghijkl'[i]}`, { type: 'paragraph', text: `Part ${i + 1}.` },
      [1 + Math.floor(i / 3), 1 + (i % 3) * 8, 2 + Math.floor(i / 3), 9 + (i % 3) * 8])) },
  { id: 'pull-quote', title: 'Pull quote', group: 'basics', members: [
    member('quote', { type: 'quote', text: 'A shape is a promise.', attribution: 'A designer' }, [1, 1, 2, 19]),
  ] },
];

/** A valid composition to break, one rule at a time. @param {(c: any) => void} change */
const broken = (change) => {
  const input = structuredClone(VALID[2]);
  change(input);
  return input;
};
const link = (/** @type {string} */ href) => ({ id: 'link-card', title: 'Link card', members: [
  member('go', { type: 'action', label: 'Go', href }, [1, 1, 2, 9])] });

let reads = 0;
/** How many times a composition's getter has run: admission copies data and never runs code, so this stays 0. */
export const getterReads = () => reads;
const getter = broken(() => {});
Object.defineProperty(getter.members[0].block, 'heading', { enumerable: true, get() { reads++; return 'Hi'; } });
const revoked = Proxy.revocable(broken(() => {}), {});
revoked.revoke();

/** @type {[label: string, expect: string, input: unknown][]} */
export const HOSTILE = [
  // Bad links: admission holds every member's fields to the block's own rules.
  ['a script link', 'block-field', link('javascript:alert(1)')],
  ['a script link in mixed case', 'block-field', link('JavaScript:alert(1)')],
  ['an inline page link', 'block-field', link('data:text/html,<p>hi</p>')],
  ['a link to a broken address', 'block-field', link('http://1.2.3.999')],
  ['a script image', 'block-field', broken((c) => { c.members[2].block.src = 'javascript:0'; })],
  ['a heading at level 9', 'block-field', broken((c) => { c.members[0].block.level = 9; })],
  ['a look that is not a token', 'block-field', broken((c) => { c.members[2].block.tone = 'Loud!'; })],
  ['a field the type lacks', 'block-field', broken((c) => { c.members[1].block.style = 'wide'; })],
  // Bad shapes.
  ['not an object', 'composition', null],
  ['a list for a composition', 'composition', [VALID[0]]],
  ['an unknown composition field', 'field', broken((c) => { c.script = 'run()'; })],
  ['an id that is not a token', 'id', broken((c) => { c.id = 'Media Split'; })],
  ['an id a built-in holds', 'id-taken', broken((c) => { c.id = 'hero'; })],
  ['a blank title', 'title', broken((c) => { c.title = ' '; })],
  ['an unknown priority', 'priority', broken((c) => { c.priority = 'urgent'; })],
  ['an unknown group', 'group', broken((c) => { c.group = 'misc'; })],
  ['no members', 'members', broken((c) => { c.members = []; })],
  ['13 members', 'members', broken((c) => {
    c.members = Array.from({ length: 13 }, (_, i) => member(`p${'abcdefghijklm'[i]}`,
      { type: 'paragraph', text: 'Words.' }, [i + 1, 1, i + 2, 9]));
  })],
  ['an unknown member field', 'field', broken((c) => { c.members[0].onclick = 'run()'; })],
  ['a raw markup block', 'block-type', broken((c) => { c.members[1].block.type = 'html'; })],
  ['a block of no type', 'block-type', broken((c) => { delete c.members[1].block.type; })],
  ['a block bound to a document field', 'block-binding',
    broken((c) => { c.members[1].block.binding = { field: 'title' }; })],
  ['a box of three lines', 'area', broken((c) => { c.members[0].wide = [1, 1, 2]; })],
  ['a box that ends before it starts', 'area', broken((c) => { c.members[0].wide = [2, 1, 1, 11]; })],
  ['a box past the grid', 'area-width', broken((c) => { c.members[2].wide = [1, 12, 4, 27]; })],
  ['a box too tall', 'area-rows', broken((c) => { c.members[2].wide = [1, 12, 40, 23]; })],
  ['boxes off the origin', 'origin', broken((c) => { for (const m of c.members) m.wide[1] += 1; })],
  ['boxes that overlap', 'overlap', broken((c) => { c.members[2].wide = [1, 10, 4, 23]; })],
  ['a tall box without its own row', 'spare-row', broken((c) => { c.members[2].wide = [1, 12, 3, 23]; })],
  // Duplicate ids: a member key twice, or a fixed block id that would collide when two copies land.
  ['a member key used twice', 'key-duplicate', broken((c) => { c.members[1].key = 'title'; })],
  ['a fixed block id', 'block-id', broken((c) => { c.members[1].block.id = 'body'; })],
  ['the same fixed id on two blocks', 'block-id', broken((c) => {
    c.members[0].block.id = 'twin';
    c.members[1].block.id = 'twin';
  })],
  // Not plain JSON data: refused as data, and nothing in it runs.
  ['a getter', 'data', getter],
  ['a revoked proxy', 'data', revoked.proxy],
  ['a cycle', 'data', broken((c) => { c.members[0].block.self = c.members[0].block; })],
  ['a sparse box', 'data', broken((c) => { c.members[0].wide = [1, 1, , 11]; })],
  ['a function', 'data', broken((c) => { c.members[0].block.level = () => 2; })],
  ['a date', 'data', broken((c) => { c.members[0].block.date = new Date(0); })],
  ['a map', 'data', broken((c) => { c.members[0].block.extra = new Map(); })],
  ['a BigInt', 'data', broken((c) => { c.members[0].block.level = 2n; })],
  ['NaN in a box', 'data', broken((c) => { c.members[0].wide = [1, 1, NaN, 11]; })],
  ['a symbol key', 'data', broken((c) => { c.members[0].block[Symbol('hidden')] = 1; })],
  ['inherited fields', 'data', Object.assign(Object.create({ title: 'Inherited' }), broken(() => {}))],
  // An own "__proto__" key is data to the copy, and not a composition field.
  ['a prototype key', 'field', JSON.parse('{"id":"proto-card","title":"Proto card","__proto__":{"members":[]},'
    + '"members":[{"key":"a","block":{"type":"paragraph","text":"Hi."},"wide":[1,1,2,9]}]}')],
];

/** Option objects that ask admission to skip a rule. None may change a refusal. @type {unknown[]} */
export const BYPASS = [
  { fields: false }, { fields: 0 }, { taken: [], fields: false }, { skip: ['block-field'] }, { trusted: true },
  { rules: [] }, { unsafe: true }, Object.create({ fields: false }), { get fields() { return false; } },
  JSON.parse('{"__proto__":{"fields":false}}'),
];
