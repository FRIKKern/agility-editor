import { isPinned, validateSection } from '../model/place.js';
import { auditFluidImport, importFluidSection } from './import-fe.js';
import { OpRefused } from './place.js';

function check(name, run) {
  try { run(); } catch (cause) { throw new Error(name, { cause }); }
}

function same(actual, expected) {
  const got = JSON.stringify(actual), want = JSON.stringify(expected);
  if (got !== want) throw new Error(`Expected ${want}, received ${got}`);
}

function refused(run) {
  try { run(); } catch (error) {
    if (error instanceof OpRefused) return;
    throw error;
  }
  throw new Error('Expected OpRefused');
}

const grid = (rowStart, colStart, rowEnd, colEnd) => ({ rowStart, colStart, rowEnd, colEnd });
const block = (id, wide, compact = undefined) => ({ id, type: 'paragraph', wide, ...(compact && { compact }) });
const source = (...blocks) => ({ id: 'sample', blocks });
const ids = (section) => section.blocks.map(({ id }) => id);
const inspect = (section) => {
  same(validateSection(section), []);
  same(auditFluidImport(section), { ok: true, findings: [] });
  const { wide, compact } = section.layout.frames;
  same([wide.ref, wide.cols, compact.cols, isPinned(compact)], [true, 24, 8, true]);
  return section.layout.frames;
};

check('imports supplied wide and compact placement and fills gaps in the compact description', () => {
  const input = { ...source(
    { id: 'figure', type: 'figure', src: 'shape.png', alt: 'A circle', caption: 'A study of shapes',
      wide: { ...grid(1, 12, 5, 25), z: -1, focal: [0, 1] },
      compact: { ...grid(3, 1, 7, 9), focal: [0.4, 0.6] } },
    { id: 'action', type: 'action', label: 'Details', href: '#sample', wide: grid(6, 1, 8, 8) },
    { id: 'heading', type: 'heading', heading: 'Shapes', wide: grid(1, 1, 3, 12), compact: grid(1, 1, 3, 9) },
    { ...block('text', grid(3, 1, 5, 12), grid(2, 1, 4, 9)), text: 'Compare the shapes.' },
  ), wideCols: 24, compactCols: 8, rowToken: 'token:row.s', gapToken: 'token:gap.l' };
  const section = importFluidSection(input);
  const { wide, compact } = inspect(section);
  same([section.id, section.type, section.layout.grid, section.layout.relations],
    ['sample', 'section', { row: 'token:row.s', gap: 'token:gap.l' }, []]);
  same(ids(section), ['heading', 'figure', 'text', 'action']);
  same(section.blocks, [
    { id: 'heading', type: 'heading', heading: 'Shapes' },
    { id: 'figure', type: 'figure', src: 'shape.png', alt: 'A circle', caption: 'A study of shapes' },
    { id: 'text', type: 'paragraph', text: 'Compare the shapes.' },
    { id: 'action', type: 'action', label: 'Details', href: '#sample' },
  ]);
  same(wide.places.figure, { area: [1, 12, 5, 25], z: -1, focal: [0, 1] });
  same(compact.places.figure, { area: [3, 1, 7, 9], focal: [0.4, 0.6] });
  same(compact.places.text.area, [7, 1, 9, 9]);
  same(compact.places.action.area, [9, 1, 11, 9]);
});

check('pushes collisions down and orders by the resulting wide positions', () => {
  const input = source(block('later', grid(5, 11, 7, 15)), block('tall', grid(1, 1, 5, 9)),
    block('collision', grid(2, 4, 5, 8)), block('beside', grid(3, 11, 5, 15)),
    block('chain', grid(7, 2, 10, 5)));
  const section = importFluidSection(input);
  const { wide, compact } = inspect(section);
  same(ids(section), ['tall', 'beside', 'collision', 'later', 'chain']);
  same(wide.places.collision.area, [5, 4, 8, 8]);
  same(wide.places.chain.area, [8, 2, 11, 5]);
  same(compact.places.beside.area, [5, 1, 7, 9]);
  same(compact.places.chain.area, [12, 1, 15, 9]);
  same(importFluidSection(input), section);
});

check('honors explicit input order and stops at the first available row', () => {
  const input = { id: 'sample', items: [block('far', grid(10, 1, 15, 9)), block('near', grid(2, 1, 4, 9)),
    block('fit', grid(3, 1, 6, 9))] };
  same(ids(importFluidSection(input)), ['near', 'fit', 'far']);
  const section = importFluidSection(input, { preserveOrder: true });
  same(ids(section), ['far', 'near', 'fit']);
  const { wide, compact } = inspect(section);
  same(wide.places.fit.area, [4, 1, 7, 9]);
  same(compact.places.far.area, [1, 1, 6, 9]);
  same(compact.places.fit.area, [8, 1, 11, 9]);
});

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

check('accepts frozen and null-prototype data and detaches both frames from the input', () => {
  const focal = [0.25, 0.75];
  const input = Object.assign(Object.create(null), source(block('one', { ...grid(1, 1, 4, 25), focal }),
    block('two', grid(2, 1, 4, 25))));
  freeze(input);
  const before = JSON.stringify(input);
  const section = importFluidSection(input, Object.freeze({ preserveOrder: false }));
  const { wide, compact } = inspect(section);
  same(section.layout.grid, { row: 'token:row.m', gap: 'token:gap.m' });
  same(compact.places.one, { area: [1, 1, 4, 9], focal });
  wide.places.one.focal[0] = 0;
  wide.places.two.area[0] = 1;
  same(compact.places.one.focal, [0.25, 0.75]);
  same(JSON.stringify(input), before);
});

check('refuses accessors without calling them, sparse lists, custom prototypes and cycles', () => {
  const wide = grid(1, 1, 3, 5);
  const item = block('one', wide);
  let reads = 0;
  const accessor = { enumerable: true, get() { reads++; return 1; } };
  const getter = (value, key) => Object.defineProperty(value, key, accessor);
  const cyclic = source(item);
  Object.assign(cyclic, { self: cyclic });
  for (const bad of [getter(source(item), 'id'), source(getter({ ...item }, 'label')),
    source(block('a', getter({ ...wide }, 'rowStart'))), source(...Array(1)), { id: 's', items: Array(1) },
    source(block('a', { ...wide, focal: Array(2) })), source(Object.create(item)), Object.create(source(item)),
    source(block('a', new (class Frame {})())), source({ ...item, [Symbol('extra')]: true }), cyclic,
    source({ ...item, ['__proto__']: {} }), source(getter({ ...item }, 'extra'))]) {
    refused(() => importFluidSection(bad));
  }
  refused(() => importFluidSection(source(item), getter({}, 'preserveOrder')));
  same(reads, 0);
});

check('imports an explicitly blank grid only by request, never a missing list', () => {
  const options = { allowEmpty: true };
  const section = importFluidSection(source(), options);
  same(section.blocks, []);
  same(validateSection(section), []);
  same(auditFluidImport(section, options), { ok: true, findings: [] });
  same(auditFluidImport(section).ok, false);
  refused(() => importFluidSection({ id: 'sample' }, options));
  refused(() => importFluidSection({ ...source(), items: [] }, options));
  refused(() => importFluidSection(source(), JSON.parse('{"allowEmpty":"yes"}')));
  section.layout.frames.wide.cols = 12;
  same(auditFluidImport(section, options).ok, false);
});

check('refuses malformed descriptors, unsafe targets and row overflow', () => {
  const wide = grid(1, 1, 3, 25);
  const item = block('one', wide);
  for (const bad of [null, source(), source(item, item), source(block('constructor', wide)),
    { ...source(item), wideCols: 23 }, { ...source(item), compactCols: 9 }, { ...source(item), rowToken: '12px' },
    { ...source(item), items: [item] }, source(block('a', grid(0, 1, 3, 9))), source(block('a', grid(1, 1, 3, 26))),
    source(block('a', wide, grid(1, 1, 3, 10))), source(block('a', { ...wide, focal: [0.1, 1.1] })),
    source(block('a', { ...wide, focal: {} })), source(block('a', { ...wide, z: 0.5 })),
    source({ ...item, href: 'java\tscript:trigger()' }), source({ ...item, src: 'data:text/html,example' }),
    source({ ...item, src: '//media.invalid/shape' })]) {
    refused(() => importFluidSection(bad));
  }
  const limit = Number.MAX_SAFE_INTEGER;
  const bottom = grid(limit - 2, 1, limit, 25);
  refused(() => importFluidSection(source(block('one', bottom), block('two', bottom))));
});

check('audits overlaps, columns, unsafe focal marks, missing places and invalid seam tokens', () => {
  const fresh = () => importFluidSection(source(block('one', grid(1, 1, 3, 5)), block('two', grid(3, 1, 5, 5))));
  const cases = {
    overlap: ({ layout }) => { layout.frames.compact.places.two.area = [2, 1, 4, 9]; },
    cols: ({ layout }) => { layout.frames.wide.cols = 23; },
    focal: ({ layout }) => { layout.frames.wide.places.one.focal = [-0.1, 1]; },
    'place-missing': ({ layout }) => { delete layout.frames.compact.places.one; },
    'grid-token': ({ layout }) => { layout.grid.gap = '12px'; },
  };
  for (const [code, tamper] of Object.entries(cases)) {
    const section = fresh();
    tamper(section);
    const { ok, findings } = auditFluidImport(section);
    same([ok, ...findings.map((finding) => finding.code)], [false, code]);
  }
  same(auditFluidImport({ blocks: [null] }).ok, false);
});
