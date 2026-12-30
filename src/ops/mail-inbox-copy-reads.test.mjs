import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { budget, preheaderHtml, spacer } from './mail-inbox-copy.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const ownKeys = Reflect.ownKeys;

const OPEN = '<div style="display: none; max-height: 0; overflow: hidden; mso-hide: all;" dir="auto">';
const SPACER = '&zwnj;&nbsp;';
const FAMILY = '\u{1f469}‍\u{1f469}‍\u{1f467}';

/** Every result the module gives for a fixed set of inputs, read while whatever is planted is in place. */
const results = () => [
  budget(`Harbour notes ${FAMILY} é`, 15), budget('', 3), budget('abc', 0), budget('ab', 5),
  preheaderHtml('<a & "b" \'c\'>\r\ud800', 2), preheaderHtml('', 0), preheaderHtml('plain', 1), spacer(3),
];
const EXPECTED = [
  { text: `Harbour notes ${FAMILY}`, graphemes: 15, sourceGraphemes: 17, limit: 15 },
  { text: '', graphemes: 0, sourceGraphemes: 0, limit: 3 },
  { text: '', graphemes: 0, sourceGraphemes: 3, limit: 0 },
  { text: 'ab', graphemes: 2, sourceGraphemes: 2, limit: 5 },
  `${OPEN}&lt;a &amp; &quot;b&quot; &#39;c&#39;&gt;&#13;�${SPACER}${SPACER}</div>`,
  `${OPEN}</div>`, `${OPEN}plain${SPACER}</div>`, { count: 3, placement: 'after-preheader' },
];

test('budgets and the preheader read as before', () => {
  deepEqual(results(), EXPECTED);
});
