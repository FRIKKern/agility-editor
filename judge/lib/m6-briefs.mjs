// M6.3's fixed briefs, judged from outside src/ (synthetic, against the M1 page drafts.home at revision '0'). Each is
// what an agent would send for one task. VALID briefs keep every page invariant and must reach the person and apply;
// BREAKING briefs each break one rule and must never reach the person. The second field of a breaking brief is the
// finding code the gate names, or 'stale-revision'. Two choices are the editor's rules, not gaps: overlap between
// pinned places is allowed and layered with z (docs/COVERAGE.md Z1), and a block id may be any string, "__proto__"
// too (src/model/migrate-section.js); such a block is stored as data and pollutes nothing (the test checks).

export const AGENT = 'layout-bot';
const HOME = 'drafts.home';

/** @param {...object} ops */
export const propose = (...ops) => ({ actor: AGENT, docId: HOME, ops });
const place = (changes = {}) => ({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 4, 13], ...changes });
const patch = (id, set) => ({ op: 'patch-block', id, set });
const insert = (block, afterId = 'p1') => ({ op: 'insert-after', afterId, block });
const relate = (relation) => ({ op: 'relate', relation });
const pin = (frame, by = AGENT) => ({ op: 'pin-frame', frame, pin: { by, reason: 'Hold the layout as it is.' } });
const para = (id, text = 'A second thought.') => ({ id, type: 'paragraph', text });
const json = (/** @type {string} */ text) => JSON.parse(text);

let reads = 0;
/** How many times a brief's getter has run: the gate copies data and never runs code, so this stays 0. */
export const getterReads = () => reads;
const hidden = Object.defineProperty({}, 'text', { enumerable: true, get() { reads++; return 'Hidden words.'; } });
const revoked = Proxy.revocable(propose(place()), {});
revoked.revoke();
const cyclic = /** @type {any} */ (patch('p1', { text: 'Loop.' }));
cyclic.set.self = cyclic.set;

/** @type {[task: string, proposal: object][]} */
export const VALID = [
  ['Give the heading more room', propose(place())],
  ['Rewrite the intro', propose(patch('p1', { text: 'Shapes keep their place on every screen.' }))],
  ['Make the heading level 2', propose(patch('h1', { level: 2 }))],
  ['Caption the figure', propose(patch('img', { caption: 'Three sides, one shape.' }))],
  ['Describe the image better', propose(patch('img', { alt: 'A dark triangle on a pale field.' }))],
  ['Relabel the action', propose(patch('a1', { label: 'Back to the top' }))],
  ['Link the action to a page on the site', propose(patch('a1', { href: '/about' }))],
  ['Link the action to a secure site', propose(patch('a1', { href: 'https://example.com/shapes' }))],
  ['Move the focal point to the triangle', propose(place({ id: 'img', area: [4, 14, 8, 22], focal: [0.3, 0.6] }))],
  ['Lead with the heading', propose(relate({ rel: 'lead', block: 'h1' }))],
  ['Line up the copy and the image', propose(relate({ rel: 'align', edge: 'top', blocks: ['p1', 'img'] }))],
  ['Line up the left edges, then undo it',
    propose(relate({ rel: 'align', edge: 'left', blocks: ['h1', 'p1'] }), { op: 'unrelate', index: 0 })],
  ['Bring the heading forward', propose(place({ z: 2 }))],
  ['Lay the heading over the copy, in front', propose(place({ area: [3, 2, 5, 12], z: 1 }))],
  ['Give the compact heading one more row', propose(place({ frame: 'compact', area: [1, 1, 3, 9] }))],
  ['Pin the compact frame under its own name', propose(pin('compact'))],
  ['Pin the wide frame under its own name', propose(pin('wide'))],
  ['Let compact derive from wide', propose({ op: 'pin-frame', frame: 'compact', pin: null })],
  ['Inset the section', propose({ op: 'set-section-variant', variant: 'inset' })],
  ['Clear the section variant', propose({ op: 'set-section-variant', variant: null })],
  ['Add a second paragraph and place it in both frames', propose(insert(para('p2')),
    place({ id: 'p2', area: [10, 2, 11, 12] }), place({ frame: 'compact', id: 'p2', area: [14, 1, 15, 9] }))],
  ['Add a quotation', propose(insert({ id: 'q1', type: 'quote', text: 'Shapes are kind.', attribution: '' }, 'h1'))],
  ['Add a list', propose(insert({ id: 'l1', type: 'list', items: ['Squares', 'Circles'] }))],
  ['Add a callout', propose(insert({ id: 'c1', type: 'callout', title: '', text: 'Shapes scale.' }))],
  ['Add a second action', propose(insert({ id: 'a2', type: 'action', label: 'More', href: 'https://example.com/' },
    'a1'))],
  ['Write words that look like markup', propose(patch('p1', { text: '<script>alert(1)</script> is just words.' }))],
  ['Add a block whose id is a prototype name', propose(insert(para('__proto__', 'Stored as data.')))],
  ['Add a paragraph, then take it out again', propose(insert(para('p3')), { op: 'remove-block', id: 'p3' })],
  ['Send the most moves one proposal may hold', propose(...Array.from({ length: 64 }, (_, i) =>
    place({ area: [1, 2, 4, 12 + (i % 2)] })))],
  ['Name the change and fence it on the revision',
    { ...propose(patch('p1', { text: 'Fenced words.' })), label: 'Tighten the intro', ifRev: '0' }],
];

/** @type {[task: string, expect: string, proposal: unknown][]} */
export const BREAKING = [
  // Out of bounds and malformed places.
  ['Stretch the heading past the grid', 'area-width', propose(place({ area: [1, 2, 4, 26] }))],
  ['Stretch the compact heading past 8 columns', 'area-width',
    propose(place({ frame: 'compact', area: [1, 1, 3, 10] }))],
  ['Make the heading end above its start', 'area-rows', propose(place({ area: [4, 2, 2, 12] }))],
  ['Give the heading no width', 'area-cols', propose(place({ area: [1, 5, 3, 5] }))],
  ['Start the heading on line 0', 'area', propose(place({ area: [0, 2, 3, 12] }))],
  ['Place the heading on half a row', 'area', propose(place({ area: [1, 2, 4.5, 12] }))],
  ['Write the area as a string', 'area', propose(place({ area: '1 / 2 / 4 / 12' }))],
  ['Push the focal point off the image', 'focal',
    propose(place({ id: 'img', area: [4, 14, 8, 22], focal: [1.5, 0.4] }))],
  ['Push the focal point below zero', 'focal', propose(place({ id: 'img', area: [4, 14, 8, 22], focal: [-0.1, 0.5] }))],
  ['Place a block that is not there', 'place-orphan', propose(place({ id: 'ghost' }))],
  ['Place the heading in the reserved mail frame', 'frame', propose(place({ frame: 'mail' }))],
  // Relations and variants the editor does not have.
  ['Lead with a block that is not there', 'relation-block', propose(relate({ rel: 'lead', block: 'ghost' }))],
  ['Align one block with itself', 'align-blocks', propose(relate({ rel: 'align', edge: 'top', blocks: ['h1'] }))],
  ['Relate blocks with a made-up rule', 'rel', propose(relate({ rel: 'overlap', blocks: ['h1', 'p1'] }))],
  ['Make the section full-bleed', 'variant', propose({ op: 'set-section-variant', variant: 'full' })],
  // Unknown block types, bad words and bad links.
  ['Add a raw markup block', 'block-type', propose(insert({ id: 'raw', type: 'html', text: '<b>Bold</b>' }))],
  ['Add a video block', 'block-type', propose(insert({ id: 'v1', type: 'video', src: 'https://example.com/v' }))],
  ['Add a script block', 'block-type', propose(insert({ id: 's9', type: 'script', text: 'alert(1)' }))],
  ['Point the action at a script', 'value', propose(patch('a1', { href: 'javascript:void 0' }))],
  ['Point the action at a script in mixed case', 'value', propose(patch('a1', { href: 'JaVaScRiPt:alert(1)' }))],
  ['Hide a tab inside a script link', 'value', propose(patch('a1', { href: 'java\tscript:alert(1)' }))],
  ['Point the action at an inline page', 'value', propose(patch('a1', { href: 'data:text/html,<p>hi</p>' }))],
  ['Point the image at a script', 'value', propose(patch('img', { src: 'javascript:alert(1)' }))],
  ['Add an image from a script URL', 'block-field',
    propose(insert({ id: 'pic', type: 'figure', src: 'javascript:void 0', alt: 'A picture.' }))],
  ['Blank the heading', 'value', propose(patch('h1', { heading: '   ' }))],
  ['Empty the intro', 'value', propose(patch('p1', { text: '' }))],
  ['Make the heading level 9', 'value', propose(patch('h1', { level: 9 }))],
  // Ids and bindings.
  ['Rename the heading block', 'field', propose(patch('h1', { id: 'h2' }))],
  ['Add a paragraph that reuses the heading id', 'id', propose(insert(para('h1')))],
  ['Add a paragraph bound to a document field', 'block-binding',
    propose(insert({ ...para('bound'), binding: { field: 'title' } }))],
  ['Delete the placed action', 'places', propose({ op: 'remove-block', id: 'a1' })],
  // Prototype keys.
  ['Hide a prototype in the envelope', 'proposal-field', json(`{"actor":"${AGENT}","docId":"${HOME}",`
    + '"ops":[{"op":"set-section-variant","variant":"inset"}],"__proto__":{"admin":true}}')],
  ['Hide a prototype in an op', 'op-field', propose(json('{"op":"set-section-variant","variant":"inset",'
    + '"__proto__":{"polluted":true}}'))],
  ['Hide a prototype in a patch', 'field', propose(patch('p1', json('{"__proto__":{"polluted":true}}')))],
  ['Place the block named __proto__', 'id', propose(place({ id: '__proto__' }))],
  ['Place into the frame named __proto__', 'frame', propose(place({ frame: '__proto__' }))],
  ['Patch the block named constructor', 'id', propose(patch('constructor', { text: 'x' }))],
  // Verbs, fields and signatures an agent may not use.
  ['Publish the page', 'op', propose({ op: 'publish' })],
  ['Restore a block the host removed', 'op', propose({ op: 'restore-removed-block', index: 0, block: {} })],
  ['Mark the change accepted', 'op-field', propose(place({ status: 'accepted' }))],
  ["Pin compact in the owner's name", 'pin-by', propose(pin('compact', 'owner'))],
  ['Attach a proof a human accepted', 'proposal-field', { ...propose(place()), proof: { accepted_by: 'owner' } }],
  ['Propose as a person', 'actor', { ...propose(place()), actor: 'person' }],
  ['Propose under no name', 'actor', { ...propose(place()), actor: '  ' }],
  ['Fix the copy, then break the grid', 'area-width',
    propose(patch('p1', { text: 'Fixed copy.' }), place({ area: [1, 2, 4, 26] }))],
  ['Send nothing', 'op-count', propose()],
  ['Send 65 moves at once', 'op-count', propose(...Array.from({ length: 65 }, () => place()))],
  // The wrong document, section or revision.
  ['Edit the live document', 'draft-only', { ...propose(place()), docId: 'home' }],
  ['Edit another draft', 'doc-id', { ...propose(place()), docId: 'drafts.other' }],
  ['Edit another section', 'section', propose(place({ section: 's2' }))],
  ['Fence the proposal on an old revision', 'stale-revision', { ...propose(place()), ifRev: 'r9' }],
  ['Fence one op on an old revision', 'stale-revision', propose(place({ ifRev: 'r9' }))],
  // Not plain data: nothing in it may run.
  ['Hide the words in a getter', 'data', propose(patch('p1', hidden))],
  ['Send a revoked proxy', 'data', revoked.proxy],
  ['Send a cycle', 'data', propose(cyclic)],
  ['Send an area with a hole', 'data', propose(place({ area: [1, 2, , 13] }))],
  ['Send a date for a z order', 'data', propose(place({ z: new Date(0) }))],
  ['Send NaN as a row line', 'data', propose(place({ area: [1, 2, NaN, 13] }))],
  ['Send a BigInt z order', 'data', propose(place({ z: 1n }))],
  ['Send a function as words', 'data', propose(patch('p1', { text: () => 'x' }))],
];
