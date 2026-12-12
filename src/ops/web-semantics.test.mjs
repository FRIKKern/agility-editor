import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditWebSemantics, projectWebSemantics } from './web-semantics.js';

const main = { type: 'main', id: 'story' };
const heading = (/** @type {number} */ level, /** @type {string} */ title) =>
  ({ type: 'heading', id: title, level, heading: title });
const findings = (/** @type {unknown} */ input) => auditWebSemantics(input).map(({ code, path }) => [code, path]);
const names = (/** @type {unknown} */ input) =>
  projectWebSemantics(input).accessibleNames.map(({ id, tag, name }) => [id, tag, name]);

test('projects the native elements and landmark roles from blocks and sections', () => {
  const page = {
    blocks: [
      { type: 'hero', id: 'welcome', heading: 'Welcome', label: 'Site header' },
      { type: 'nav', id: 'menu', label: 'Sections' },
    ],
    sections: [
      { type: 'section', id: 'story', role: 'main', 'aria-labelledby': 'guide', blocks: [heading(2, 'guide')] },
      { type: 'section', id: 'notes', landmark: 'complementary', 'aria-label': 'Notes' },
      { type: 'section', id: 'end', landmark: 'footer' },
    ],
    skipLinks: [{ id: 'jump', label: 'Skip to main content', href: '#story' }],
  };
  const { surface, landmarks, headings, skipLinks } = projectWebSemantics(page);
  assert.equal(surface, 'web');
  assert.deepEqual(landmarks.map(({ id, tag, role, label }) => [id, tag, role, label]), [
    ['welcome', 'header', 'banner', 'Site header'],
    ['menu', 'nav', 'navigation', 'Sections'],
    ['story', 'main', 'main', 'guide'],
    ['notes', 'aside', 'complementary', 'Notes'],
    ['end', 'footer', 'contentinfo', 'Footer'],
  ]);
  assert.equal(landmarks[2].path, 'sections[0]');
  assert.deepEqual(headings, [{
    id: 'welcome', path: 'blocks[0]', level: 1, tag: 'h1', text: 'Welcome', children: [
      { id: 'guide', path: 'sections[0].blocks[0]', level: 2, tag: 'h2', text: 'guide', children: [] },
    ],
  }]);
  assert.deepEqual(skipLinks, [{ id: 'jump', path: 'skipLinks[0]', href: '#story', targetId: 'story' }]);
  assert.deepEqual(auditWebSemantics(page), []);
});

test('keeps landmark labels unique and preserves authored suffixes', () => {
  const blocks = [
    { type: 'nav', label: '  Browse  here\n' },
    { type: 'nav', label: 'browse here' },
    { type: 'aside', label: 'Browse here 2' },
    { type: 'nav', label: 'Browse here' },
    { type: 'nav' },
    { type: 'nav' },
  ];
  assert.deepEqual(projectWebSemantics(blocks).landmarks.map(({ label }) => label), [
    'Browse here', 'browse here 3', 'Browse here 2', 'Browse here 4', 'Navigation', 'Navigation 2',
  ]);
});

test('keeps banners and content information at page scope', () => {
  const page = {
    sections: [
      { type: 'section', blocks: [{ type: 'header', id: 'banner' }] },
      {
        ...main,
        blocks: [
          { type: 'header', id: 'local-header' },
          { type: 'footer', id: 'local-footer' },
          { type: 'aside', id: 'notes' },
        ],
      },
      { type: 'footer', id: 'footer' },
    ],
  };
  assert.deepEqual(projectWebSemantics(page).landmarks.map(({ id }) => id), ['banner', 'story', 'notes', 'footer']);
});

test('builds peers and branches from native and model headings', () => {
  const section = { ...main, blocks: [
    { type: 'h1', id: 'start', content: 'Start' },
    { type: 'heading', id: 'one', text: 'One' },
    heading(3, 'nested'),
    heading(4, 'fourth'),
    heading(5, 'fifth'),
    { type: 'h6', id: 'bottom', text: 'Bottom' },
    heading(3, 'peer'),
    { type: 'paragraph', role: 'heading', id: 'two', content: { text: 'Two' } },
  ] };
  const [start] = projectWebSemantics(section).headings;
  const [one, two] = start.children;
  const [nested, peer] = one.children;
  assert.deepEqual([start.tag, one.tag, two.tag, nested.tag, peer.tag], ['h1', 'h2', 'h2', 'h3', 'h3']);
  assert.deepEqual([start.text, one.text, two.text], ['Start', 'One', 'Two']);
  assert.equal(nested.children[0].children[0].children[0].tag, 'h6');
});

test('reports heading skips and ignores invalid levels when comparing adjacent headings', () => {
  const blocks = [
    main,
    heading(1, 'start'),
    heading(8, 'invalid'),
    { type: 'heading', level: 3, heading: ' \t\u200B ', label: 'Editor label' },
    heading(3, 'peer'),
    heading(2, 'return'),
  ];
  assert.deepEqual(findings(blocks), [
    ['heading-level', 'blocks[2]'],
    ['empty-heading', 'blocks[3]'],
    ['heading-skip', 'blocks[3]'],
  ]);
  assert.deepEqual(projectWebSemantics(blocks).headings[0].children.map(({ level }) => level), [3, 3, 2]);
});

test('reports absent and multiple main landmarks and duplicate landmark IDs', () => {
  assert.deepEqual(findings([]), [['missing-main', 'landmarks']]);
  assert.deepEqual(findings([
    main,
    { type: 'nav', id: 'menu' },
    { type: 'section', role: 'main', id: 'other' },
    { type: 'aside', id: 'menu' },
  ]), [
    ['multiple-main', 'blocks[2]'],
    ['duplicate-landmark-id', 'blocks[3].id'],
  ]);
});

test('resolves forward, percent-encoded, and exact fragment IDs in declared skip links', () => {
  const blocks = [
    { type: 'skip-link', id: 'start', text: 'Skip to content', href: '#story' },
    { type: 'link', skipLink: true, label: 'Skip to notes', target: 'notes-été' },
    { type: 'action', skipLink: true, label: 'Skip to notes', href: '#notes-%C3%A9t%C3%A9' },
    { type: 'skip-link', label: 'Skip to literal ID', href: '#x%25' },
    { type: 'link', label: 'Read the footnote', href: '#elsewhere' },
    { ...main, blocks: [{ id: 'notes-été' }, { id: 'x%' }, { id: 'x%25' }] },
  ];
  assert.deepEqual(projectWebSemantics(blocks).skipLinks.map(({ targetId }) => targetId),
    ['story', 'notes-été', 'notes-été', 'x%25']);
  assert.deepEqual(auditWebSemantics(blocks), []);
});

test('reports empty, external, malformed, missing, case-mismatched, and ambiguous skip targets', () => {
  const hrefs = ['#', '/guide#story', '#%zz', '#nowhere', '#Story', '#repeat'];
  const blocks = [
    main,
    ...hrefs.map((href) => ({ type: 'skip-link', label: 'Skip', href })),
    { id: 'repeat' },
    { id: 'repeat' },
  ];
  assert.deepEqual(projectWebSemantics(blocks).skipLinks.map(({ targetId }) => targetId), hrefs.map(() => null));
  assert.deepEqual(findings(blocks), hrefs.map((_, index) => ['broken-skip-link', `blocks[${index + 1}]`]));
});

test('prefers ordered ID references, then ARIA labels and native text', () => {
  const blocks = [
    main,
    { type: 'button', id: 'save', 'aria-labelledby': 'save space missing page space', 'aria-label': 'Save' },
    { type: 'paragraph', id: 'page', text: '  page  ' },
    { type: 'paragraph', id: 'space', ariaLabelledBy: 'page', content: 'the  current' },
    { type: 'link', id: 'settings', ariaLabelledBy: 'missing', ariaLabel: 'Settings', label: 'Open' },
    { type: 'cta', id: 'more', label: 'Learn more', href: '/about' },
    { type: 'link', id: 'home', child: { alt: 'Home' } },
    { type: 'link', id: 'help', content: { alt: 'Help' } },
  ];
  assert.deepEqual(names(blocks), [
    ['save', 'button', 'Save the current page'],
    ['settings', 'a', 'Settings'],
    ['more', 'a', 'Learn more'],
    ['home', 'a', 'Home'],
    ['help', 'a', 'Help'],
  ]);
});

test('derives image names and reports nameless controls and informative images', () => {
  const blocks = [
    main,
    { type: 'image', id: 'map', alt: '👩‍🚒 Trail map' },
    { type: 'figure', id: 'route', child: { alt: 'Walking route' } },
    { type: 'image', id: 'cover', 'aria-label': 'Cover', alt: 'Book' },
    { type: 'image', id: 'missing', src: 'banner.svg', caption: 'Image caption' },
    { type: 'media', id: 'spacer', decorative: true, alt: 'Ornament' },
    { type: 'button', id: 'open', label: '\u200B', href: '/open' },
    { type: 'link', id: 'badge', child: { decorative: true, alt: 'Badge' } },
  ];
  assert.deepEqual(names(blocks), [
    ['map', 'img', '👩‍🚒 Trail map'], ['route', 'img', 'Walking route'], ['cover', 'img', 'Cover'],
    ['missing', 'img', ''], ['spacer', 'img', ''], ['open', 'button', ''], ['badge', 'a', ''],
  ]);
  assert.deepEqual(findings(blocks), [
    ['missing-alt', 'blocks[4]'], ['empty-accessible-name', 'blocks[6]'], ['empty-accessible-name', 'blocks[7]'],
  ]);
});

test('never invokes getters on the root, blocks, or nested name sources', () => {
  const trap = () => { throw new Error('accessed a getter'); };
  const action = { type: 'action', id: 'more', text: 'Learn more' };
  for (const key of ['ariaLabel', 'aria-labelledby', 'label', 'role', 'blocks', 'skipLink'])
    Object.defineProperty(action, key, { get: trap, enumerable: true });
  const child = Object.defineProperty({ ariaLabel: 'Trail map' }, 'alt', { get: trap });
  const page = Object.defineProperty({ blocks: [main, action, { type: 'link', id: 'map', child }] },
    'sections', { get: trap });
  assert.deepEqual(names(page), [['more', 'a', 'Learn more'], ['map', 'a', 'Trail map']]);
  assert.deepEqual(auditWebSemantics(page), []);
});

test('accepts null prototypes and rejects custom or inherited records and fields', () => {
  const inherited = Object.assign(Object.create({ label: 'Inherited name' }), { type: 'action', id: 'fake' });
  const nullRecord = Object.assign(Object.create(null), { type: 'main', id: '__proto__' });
  const source = Object.create({ get alt() { throw new Error('read inherited alt'); } });
  const action = { type: 'link', id: 'jump', skipLink: true, href: '#__proto__', child: source };
  const blocks = [inherited, nullRecord, action];
  const input = Object.assign(Object.create(null), { blocks });
  Object.defineProperty(Object.prototype, 'ariaLabel', {
    configurable: true, get() { throw new Error('read inherited ARIA label'); },
  });
  try {
    assert.deepEqual(names(input), [['jump', 'a', '']]);
    assert.equal(projectWebSemantics(input).skipLinks[0].targetId, '__proto__');
    assert.deepEqual(findings(input), [['empty-accessible-name', 'blocks[2]']]);
    assert.deepEqual(findings(Object.create({ blocks })), [['missing-main', 'landmarks']]);
  } finally {
    delete Object.prototype['ariaLabel'];
  }
});

test('ignores sparse slots, accessor elements, and overridden array iteration', () => {
  const trap = () => { throw new Error('read an accessor or inherited index'); };
  const blocks = new Array(4_000_000_000);
  const prototype = Object.create(Array.prototype, { 1: { get: trap }, 2: { value: main } });
  Object.setPrototypeOf(blocks, prototype);
  Object.defineProperty(blocks, '3', { get: trap, enumerable: true });
  Object.defineProperty(blocks, Symbol.iterator, { get: trap });
  blocks[4] = { type: 'heading', level: 2 };
  blocks['01'] = main;
  assert.deepEqual(findings(blocks), [['empty-heading', 'blocks[4]'], ['missing-main', 'landmarks']]);
});

test('handles cycles without swallowing a second occurrence of a shared block', () => {
  const group = { type: 'section', blocks: [] };
  const nav = { type: 'nav', id: 'menu' };
  group.blocks = [nav, group, nav];
  assert.deepEqual(findings([main, group]), [['duplicate-landmark-id', 'blocks[1].blocks[2].id']]);
});

/** @param {unknown} value */
function assertFrozen(value) {
  if (value && typeof value === 'object') {
    assert.equal(Object.isFrozen(value), true);
    for (const child of Object.values(value)) assertFrozen(child);
  }
}

test('returns stable, deeply frozen snapshots', () => {
  const blocks = [main, heading(1, 'start'), heading(3, 'nested'), { type: 'skip-link', text: 'Skip' }];
  const projection = projectWebSemantics(blocks);
  const diagnostics = auditWebSemantics(blocks);
  assertFrozen(projection);
  assertFrozen(diagnostics);
  assert.deepEqual(projectWebSemantics(blocks), projection);
  assert.deepEqual(auditWebSemantics(blocks), diagnostics);
  assert.equal(Object.isFrozen(main), false);
  blocks[1].heading = 'Changed';
  assert.equal(projection.headings[0].text, 'start');
});
