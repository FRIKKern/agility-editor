// M2.4 readiness check. Run separately from the tree checks while journeys await independent sign-off.
// Read docs/JOURNEYS.md by default, or a Markdown ledger from stdin with -.
import { readFileSync } from 'node:fs';

const REQUIRED = ['J01', 'J02', 'J03', 'J04', 'A01'];
const handle = (value) => value.toLowerCase().replace(/^@/, '');
const missing = (value) => !value || /^(?:unsigned|pending|tbd|n\/a|-)$/i.test(value);

function checkLine(line) {
  if (/^unsigned\b/i.test(line)) return 'unsigned';
  const fields = line.split('|').map((field) => field.trim());
  if (fields.length !== 5) return 'expected builder | signer | date | SHA | evidence';
  const [builder, signer, date, sha, evidence] = fields;
  for (const [role, value] of Object.entries({ builder, signer })) {
    if (missing(handle(value)) || !/^@?[a-z0-9_][a-z0-9_.-]*$/i.test(value)) return `missing or invalid ${role}`;
  }
  if (handle(builder) === handle(signer)) return 'the builder cannot sign their own journey';
  const day = new Date(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) || !day.toISOString().startsWith(date))
    return 'missing or invalid date (YYYY-MM-DD)';
  if (!/^[a-f0-9]{40}$/i.test(sha) || /^0+$/.test(sha)) return 'missing or invalid commit SHA';
  if (missing(evidence)) return 'missing evidence';
}

function checkSignoffs(text) {
  const journeys = new Map();
  const failures = [];
  for (const section of text.split(/^## /m).slice(1)) {
    const id = /^([A-Z]+\d+):/.exec(section)?.[1];
    if (!REQUIRED.includes(id)) continue;
    if (journeys.has(id)) failures.push(`${id}: duplicate journey`);
    const lines = [...section.matchAll(/^Signed:(.*)$/gm)].map((m) => m[1].trim());
    journeys.set(id, lines);
  }
  for (const id of REQUIRED) {
    const lines = journeys.get(id);
    if (!lines) failures.push(`${id}: missing journey`);
    else if (lines.length !== 1) failures.push(`${id}: expected one Signed: line, found ${lines.length}`);
    else {
      const problem = checkLine(lines[0]);
      if (problem) failures.push(`${id}: ${problem}`);
    }
  }
  return failures;
}

const source = process.argv[2] === '-' ? 0 : new URL('../docs/JOURNEYS.md', import.meta.url);
const failures = checkSignoffs(readFileSync(source, 'utf8'));
for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length) process.exitCode = 1;
else console.log(`M2.4: all ${REQUIRED.length} journeys signed by non-builders`);
