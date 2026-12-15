// M2.3 owner review. A passing Chrome run alone cannot sign a capture.
import { readFileSync } from 'node:fs';

const required = ['C01', 'C02', 'C03'];
const owner = 'FRIKKern';

function evidenceRef(value) {
  if (/^https:\/\//i.test(value) && URL.canParse(value) && !/\s/.test(value)) {
    const url = new URL(value);
    return !url.username && !url.password && url.pathname.length > 1;
  }
  // A relative path into a proof bundle. Require an actual path, so placeholders cannot count.
  return /^(?:[\w-][\w.-]*\/)+[\w-][\w.-]*$/.test(value) && !/^n\/a$/i.test(value);
}

function problem(line) {
  if (/^unsigned\b/i.test(line)) return 'unsigned';
  const parts = line.split('|').map(field => field.trim());
  if (parts.length !== 4) return 'expected owner | date | SHA | evidence';
  const [signer, date, sha, evidence] = parts;
  if (signer.replace(/^@/, '').toLowerCase() !== owner.toLowerCase()) return 'expected owner account';
  const day = new Date(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) || !day.toISOString().startsWith(date)
    || day.getTime() > Date.now()) return 'invalid review date';
  if (!/^[0-9a-f]{40}$/i.test(sha) || /^0+$/.test(sha)) return 'invalid commit SHA';
  if (!evidenceRef(evidence)) return 'missing or invalid evidence';
}

const source = process.argv[2] === '-' ? 0 : new URL('../docs/CAPTURES.md', import.meta.url);
const sections = readFileSync(source, 'utf8').split(/^## /m).slice(1);
const failures = [];
for (const id of required) {
  const matches = sections.filter(section => section.startsWith(`${id}:`));
  if (matches.length !== 1) {
    failures.push(`${id}: ${matches.length ? 'duplicate' : 'missing'} capture`);
    continue;
  }
  const lines = [...matches[0].matchAll(/^Signed:(.*)$/gm)];
  const error = lines.length === 1 ? problem(lines[0][1].trim()) : `expected one Signed: line, found ${lines.length}`;
  if (error) failures.push(`${id}: ${error}`);
}
for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length) process.exitCode = 1;
else console.log(`M2.3: all ${required.length} captures signed by the owner`);
