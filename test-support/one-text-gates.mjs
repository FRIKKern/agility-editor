// Which result lines answer which of the goals a solution must meet, and the share of the rest. For the judging run.

/** @typedef {import('./one-text-case.mjs').Row & { saved?: boolean, safe?: boolean }} Row */
const OTHER = 'the phone shows other paragraphs';
const paste = (/** @type {Row} */ row) => !/^[TP]\d/.test(row.case);
const kept = (/** @type {Row} */ row) => row.lost === 0 && row.moved === 0;
/** @type {[string, (row: Row) => boolean, (row: Row) => boolean][]} the goal, its lines, what each must show */
const GATES = [
  ['1 no pasted word lost or moved, a long text whole or refused', paste,
    (row) => kept(row) && (row.case !== 'L11' || row.passed)],
  ['2 what is saved is what is seen, after a reload too', () => true, (row) => row.saved === true],
  ['3 nothing deleted beside a neighbour that cannot be joined', (row) => row.case === 'T6', (row) => row.passed],
  ['4 undo and redo all the way', (row) => row.case === 'T9', (row) => row.passed],
  ['5 no letter lost at speed', (row) => row.case === 'T10', (row) => kept(row) && row.passed],
  ['6 no script and no unsafe link', paste, (row) => row.safe === true],
  // Without joins, a page nobody could join on may still keep its phone layout. Joining itself is in the rest.
  ['7 the page elsewhere and an arranged phone layout (and every other CI job)', (row) => row.case.startsWith('P'),
    (row) => row.why.every((why) => /join$/.test(row.place) && ['split', OTHER].includes(why))],
];
const REST = /^(L([1-9]|10)|T([1-578]|11))$/;

/** @param {Row[]} rows @param {boolean} other texts from another file: only the goals about pasting apply */
export function gatesOf(rows, other) {
  const out = ['', 'Must be met:'], counted = rows.filter((row) => row.counts !== false);
  for (const [name, mine, good] of GATES) {
    const all = counted.filter(mine), bad = all.filter((row) => !good(row));
    if (other && !all.length) continue;
    out.push(`  ${all.length && !bad.length ? 'yes' : 'NO '}  ${name} (${all.length - bad.length} of ${all.length})`);
  }
  const rest = counted.filter((row) => REST.test(row.case));
  if (!other) out.push(`The rest: ${rest.filter((row) => row.passed).length} of ${rest.length} pass`);
  return out;
}
