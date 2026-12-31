import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { planMailDarkMode } from './mail-darkmode.js';

const CLIENTS = ['outlook-web', 'outlook-mso', 'gmail-ios', 'gmail-android'];
/** @param {number} [ink] @param {number} [surface] */
const sample = (ink = 0, surface = 1) => ({ foregroundLuminance: ink, surfaceLuminance: surface });
/** @param {string} [id] @param {string} [kind] @returns {Record<string, unknown>} */
const block = (id = 'copy', kind = 'text') => ({
  id, kind,
  light: { foreground: '--bark-ink-primary', surface: '--ui-surface-canvas', ...sample(0.4, 0) },
  dark: { foreground: '--bark-ink-night', surface: '--ui-surface-night', ...sample(1, 0) },
  inverted: Object.fromEntries(CLIENTS.map((client) => [client, sample(1, 0)])),
});
/** @param {unknown[]} blocks */
const spec = (...blocks) => ({ surface: 'email', blocks });
/** @param {{ findings: readonly { code: string, path: string }[] }} result */
const codes = (result) => result.findings.map(({ code, path }) => [code, path]);

test('a null-prototype id record and a "__proto__" id are plain data', () => {
  const result = planMailDarkMode(spec(block('__proto__'), block('constructor'), block('__proto__')));
  deepEqual(codes(result), [['mail-darkmode-spec', 'blocks[2].id']]);
  deepEqual(codes(planMailDarkMode(spec({ ...block(), id: Object.create(null) }))),
    [['mail-darkmode-spec', 'blocks[0].id']]);
  deepEqual(codes(planMailDarkMode(spec({ ...block(), kind: 'toString' }))),
    [['mail-darkmode-spec', 'blocks[0].kind']]);
  equal(planMailDarkMode(spec(block('__proto__'))).plan?.blocks[0].id, '__proto__');
});
