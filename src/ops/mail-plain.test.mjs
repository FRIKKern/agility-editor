// The plain-text part says what the HTML part says (mail-plain-text.js), on a rich synthetic page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readerState } from '../model/bound-display.js';
import { richLetterSection } from '../../test-support/rich-letter-page.mjs';
import { planMailEnvelope, renderMailPlainText } from './mail-envelope.js';

const EXPECTED = [
  'The Allotment Letter', 'Seed swaps, a new compost bay and a frost-free week.',
  'Read the full issue (https://example.com/letter)', 'Add to calendar (https://example.com/swap.ics)',
  'The east beds on Monday.', 'This month on the plots',
  '• Seed swap on Saturday\n• Compost bay B is open\n  ◦ Greens only\n  ◦ No cooked food\n'
    + '• Water butts are back on',
  '☑ Label your trays\n☐ Bring a pot', '42\nplots tended', '3.1 t\ncompost made', '18\nnew members',
  'Tool library\nBorrow a spade for a week, free.', 'The beans came up faster than the committee.\n— Plot 12',
  'See the plots', 'Past letters', '[Image: Our logo, redrawn]',
].join('\n\n');

test('a rich page\'s plain text keeps every list item and box, and links only where a reader can open them', () => {
  const { section } = readerState(/** @type {any} */ (richLetterSection()), []);
  const text = renderMailPlainText(section);
  assert.equal(text, EXPECTED);
  assert.equal(planMailEnvelope(section, { from: 'letters@example.com' }).multipart.plainText.body, EXPECTED);
  // The page-top link and the Action with no URL yet are left out, a fragment and a relative link read as words.
  assert.doesNotMatch(text, /Back to the top|Directions|#|\(\/letters\)/);
});

test('a blocks-only document has no section, so only a bare fragment is the page top', () => {
  const text = (/** @type {any[]} */ blocks) => renderMailPlainText({ blocks });
  assert.equal(text([{ type: 'action', label: 'Top', href: '#' }, { type: 'action', label: 'Up', href: '#s' }]), 'Up');
  assert.equal(text([{ type: 'action', label: 'Soon' }, { type: 'button', label: 'Later', href: '' }]), '');
  assert.equal(text([{ type: 'link', label: 'Kept as words', href: '' }]), 'Kept as words');
  assert.equal(text([{ type: 'list', task: true, items: [{ text: 'Done', checked: true }, '', 'Open'] }]),
    '☑ Done\n☐ Open');
  assert.equal(text([{ type: 'list', ordered: true, start: 3, items: ['Three', 'Four'] }]), '3. Three\n4. Four');
});
