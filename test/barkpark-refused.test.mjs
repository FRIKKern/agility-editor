import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { toFix as fixes } from '../src/core/save-findings.js';
import { answering, ANSWERS, long, NAME, RAW, storyPage } from '../test-support/save-answers.mjs';

const ELSEWHERE = 'where the page’s other fields are edited.';
const SECTION = `The section’s title can be at most 80 characters. Shorten it ${ELSEWHERE}`;
const TITLE = `The page’s title needs at least 3 characters. Make it longer ${ELSEWHERE}`;
const TEXT = `${NAME}: the text can be at most 500 characters, now 612. Shorten it.`;
const KIND = 'Action “Return to the top” doesn’t say what kind of block it is. '
  + 'Put its words in a new block, then delete this one.';
const SOMETHING = `A field on this page didn’t pass Barkpark’s check. Look it over ${ELSEWHERE}`;

/** @param {any} [answer] @param {(draft: any) => void} [change] */
async function draftOf(answer, change = () => {}) {
  const backend = answering();
  const store = barkparkDraft(backend.options);
  const draft = structuredClone(await store.load());
  draft.section.blocks[1].text = long(612);
  change(draft);
  backend.answer = answer;
  return { backend, store, draft };
}
const reply = (/** @type {any} */ body, status = 422) => () => Response.json(body, { status });
async function refusal(answer, change) {
  const { store, draft } = await draftOf(answer, change);
  /** @type {any} */ let failure;
  await store.save(draft).catch((error) => { failure = error; });
  assert.ok(failure, 'the save rejects');
  assert.doesNotMatch(failure.message, RAW);
  return failure;
}
async function saved(answer, change) {
  const { store, draft } = await draftOf(answer, change);
  return /** @type {any} */ (await store.save(draft));
}

test('a saved draft that breaks a rule resolves with what to fix, in the author’s words', async () => {
  const several = (await saved('production-several')).toFix;
  assert.deepEqual(several.text.split('\n'), [SECTION, TEXT, KIND, '…and 1 more.']);
  assert.deepEqual(several.blocks, [{ id: 'p1', name: NAME }, { id: 'a1', name: 'Action “Return to the top”' }]);
  assert.equal((await saved('production-required-top')).toFix.text,
    `The page’s title is missing. Fill it in ${ELSEWHERE}`);
  assert.equal((await saved('production-too-long')).toFix.text, SECTION);
  assert.equal((await saved('production-required-in-block')).toFix.text,
    `${NAME} doesn’t say what kind of block it is. Put its words in a new block, then delete this one.`);
  assert.doesNotMatch(several.text, RAW);
});

test('what to fix is gone after a save without findings', async () => {
  const { backend, store, draft } = await draftOf('production-several');
  const first = await store.save(draft);
  assert.ok(first.toFix);
  backend.answer = undefined;
  const next = await store.save({ ...first, section: storyPage().sections[0] });
  assert.equal(next.toFix, undefined);
  assert.equal(next.rev, backend.page.rev);
});

test('a refused save names the fields, and the same findings read from details alone', async () => {
  const failure = await refusal('strict-several');
  assert.deepEqual(failure.message.split('\n'), ['Barkpark rejected this page. Fix this, then save again:',
    TITLE, SECTION, TEXT, '…and 1 more.']);
  assert.deepEqual(failure.toFix.blocks, [{ id: 'p1', name: NAME }]);
  const old = ANSWERS['production-several-then-publish'].response;
  assert.equal(old.error.findings, undefined);
  const lines = (await refusal(reply(old))).message.split('\n').slice(1);
  assert.deepEqual(lines, [SECTION, TEXT, KIND, '…and 1 more.']);
  const unknown = { error: { details: { sections: ['/sections/0/blocks/1/text: Must rhyme <b>'], title: 'x' } } };
  assert.equal((await refusal(reply(unknown))).message.split('\n')[1],
    `${NAME}: the text didn’t pass Barkpark’s check. Look it over.`);
  for (const body of [{}, null, { error: { findings: 'x', details: 'y' } }]) {
    assert.match((await refusal(reply(body))).message, /didn’t say which field/);
  }
});

test('a page that is too big, too many saves and a server error each say what happened', async () => {
  assert.equal((await refusal('production-too-large')).message,
    'The page is too big for Barkpark: 11.5 MB, and it can be at most 10 MB. Use smaller images or shorten the page.');
  assert.equal((await refusal(reply({}, 413))).message,
    'The page is too big for Barkpark. Use smaller images or shorten the page.');
  const many = await refusal('production-too-many');
  assert.equal(many.message, 'Barkpark is getting too many saves right now. Try again in a moment.');
  assert.equal(many.retryAfter, 1);
  const header = await refusal(() => Response.json({}, { status: 429, headers: { 'retry-after': '40' } }));
  assert.match(header.message, /Try again in 40 seconds\.$/);
  const forever = await refusal(reply({ error: { details: { retry_after: 9e9 } } }, 429));
  assert.equal(forever.retryAfter, 300);
  for (const asked of [0, 'soon', null]) {
    const answer = () => Response.json({ error: { details: { retry_after: asked } } },
      { status: 429, headers: { 'retry-after': '40' } });
    assert.equal((await refusal(answer)).retryAfter, 40, `the header stands in for ${asked}`);
  }
  assert.equal((await refusal(() => Response.json({}, { status: 429, headers: { 'retry-after': '9999' } }))).retryAfter,
    300);
  const broken = await refusal(() => new Response('<h1>Internal Server Error</h1>', { status: 500 }));
  assert.equal(broken.message, 'Barkpark had a problem, so the save isn’t confirmed. Try again in a moment.');
  assert.equal(broken.unconfirmed, true);
  const lost = await refusal(() => { throw new TypeError('Failed to fetch'); });
  assert.equal(lost.message, 'Could not reach Barkpark. Check your connection and try again.');
  assert.equal(lost.unconfirmed, true);
  const garbled = await refusal(() => new Response('<html>'));
  assert.equal(garbled.message,
    'Barkpark’s answer couldn’t be read, so the save isn’t confirmed. Try again in a moment.');
  const changed = await refusal('production-old-revision');
  assert.match(changed.message, /changed elsewhere, so your last edit wasn’t saved\. Your edits are still here\.$/);
  assert.equal(changed.rev, 'b428fd05d64ddfe294e01215cb9a5b8f');
});

test('hostile text in a finding never reaches the author', async () => {
  const html = '<img src=x onerror=alert(1)>';
  const findings = [
    { code: html, path: `/sections/0/blocks/1/${html}`, message: html, params: { max: html } },
    { code: 'string_too_long', path: `/${'x'.repeat(1_000_000)}`, message: 'y'.repeat(1_000_000),
      params: { max: html } },
    { code: 'required', path: '/__proto__/constructor', params: null },
    { code: '\u0000\u202e', path: '/sections/0/blocks/99/text', params: { max: 1e308 } },
    null, 'text', 7,
  ];
  const { message, toFix } = await refusal(reply({ error: { message: html, findings } }));
  assert.deepEqual(message.split('\n').slice(1), [`A part of ${NAME} didn’t pass Barkpark’s check. Look it over.`,
    SOMETHING, `A field on this page is missing. Fill it in ${ELSEWHERE}`, '…and 1 more.']);
  assert.ok(message.length < 700);
  assert.deepEqual(toFix.blocks, [{ id: 'p1', name: NAME }]);
  const flood = Array.from({ length: 10_000 }, (_, i) => ({ code: 'required', path: `/sections/0/blocks/1/p${i}` }));
  assert.match((await refusal(reply({ error: { findings: flood } }))).message, /…and 9800 more\.$/);
  const marked = (/** @type {any} */ draft) => { draft.section.blocks[1].text = 'Safe\u202e words\u0007 here'; };
  const finding = { code: 'required', path: '/sections/0/blocks/1/alt' };
  assert.match((await refusal(reply({ error: { findings: [finding] } }), marked)).message,
    /^Paragraph “Safe words here”: the image description is missing\. Fill it in\.$/m);
  const vague = await saved(() => Response.json({ rev: 'b', warnings: [{ code: 'new', message: html }] }));
  assert.equal(vague.toFix.text, SOMETHING);
});

test('a document field is named by its title, and gone to where a block shows it', async () => {
  const findings = [{ code: 'required', path: '/values/ingress' }, { code: 'required', path: '/values/byline' }];
  const { toFix } = await refusal(reply({ error: { findings } }), (draft) => {
    draft.fields = [{ name: 'ingress', title: 'Ingress', type: 'string' },
      { name: 'byline', title: 'Byline', type: 'string' }];
    draft.section.blocks[1].binding = { field: 'ingress', mode: 'text', fallback: 'Words' };
  });
  assert.deepEqual(toFix.text.split('\n'), ['The field “Ingress” is missing. Fill it in.',
    `The field “Byline” is missing. Fill it in ${ELSEWHERE}`]);
  assert.deepEqual(toFix.blocks.map(({ id }) => id), ['p1']);
});

test('a field with a dot in its name is found by its longest name', async () => {
  const findings = [{ code: 'string_too_long', path: '/values/author/name', params: { max: 3 } },
    { code: 'required', path: '/values/author/photo/alt' }];
  const { toFix } = await refusal(reply({ error: { findings } }), (draft) => {
    draft.fields = [{ name: 'author', title: 'Author', type: 'string' },
      { name: 'author.name', title: 'Author’s name', type: 'string' }];
    draft.values = { author: { name: 'Kari' } };
    draft.section.blocks[1].binding = { field: 'author.name', mode: 'text', fallback: 'Words' };
  });
  assert.deepEqual(toFix.text.split('\n'),
    ['The field “Author’s name” can be at most 3 characters, now 4. Shorten it.',
      `The field “Author” is missing. Fill it in ${ELSEWHERE}`]);
  assert.deepEqual(toFix.blocks.map(({ id }) => id), ['p1']);
});

test('a page without sections still says what is wrong', () => {
  const page = { sections: [], fields: [], values: {} };
  const found = ['/values/ingress', '/sections/0/blocks/1/text'].map((path) => ({ code: 'required', path }));
  assert.match(fixes(found, page).text, /^A field on this page is missing/);
});

const WRONG = { message: 'This page has a form Barkpark can’t use, so it wasn’t sent. '
  + 'Undo your last change, then save again.' };
for (const [what, change] of /** @type {[string, (draft: any) => void][]} */ ([
  ['sections as text', (draft) => { draft.sections = 'text'; }],
  ['a section as text', (draft) => { draft.section = 'text'; }],
  ['a later section without blocks', (draft) => { draft.sections = [draft.section, { id: 'later' }]; }],
  ['blocks as text', (draft) => { draft.section.blocks = 'text'; }],
  ['a block as text', (draft) => { draft.section.blocks[1] = 'text'; }],
  ['fields as text', (draft) => { draft.fields = 'text'; }],
  ['a field without a type', (draft) => { draft.fields = [{ name: 'a', title: 'A' }]; }],
  ['values as a list', (draft) => { draft.values = []; }],
])) {
  test(`${what} is refused before it is sent`, async () => {
    const { backend, store, draft } = await draftOf(undefined, change);
    await assert.rejects(store.save(draft), WRONG);
    assert.equal(backend.saves, 0);
  });
}
