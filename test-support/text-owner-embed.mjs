// The editor in somebody else's page (test-support/embed-host.mjs), in the window of the text-owner cases. The host
// answers when the case lets it (docs/TEXT-OWNER.md, rules 1, 2, 3 and 6).
import { embedHost } from './embed-host.mjs';
import { CTRL, ONE, TITLE, TWO } from './text-owner-author.mjs';
import { must, Refused, soon } from './text-owner-order.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

/** What the author and the host do there. @param {Author} a */
function there(a) {
  const waits = () => a.evaluate('window.answers.length');
  /** Lets the oldest answer go, once a step is on its way. */
  const answer = async (refuse = false) => {
    if (!await soon(async () => await waits() > 0)) throw new Refused('no step is sent');
    await a.evaluate(`window.answers.shift()(${refuse})`);
    await a.react();
  };
  /** What was typed is seen, wherever the case has come. @param {string[]} letters */
  const seen = async (...letters) => {
    const { list } = await a.seen(), all = list.map(({ text }) => text).join('\n');
    return letters.every((each) => all.includes(each)) ? [] : ['letters are lost'];
  };
  /** Ends the writing, answers what is sent, and compares the page and what is stored. @param {string[]} want */
  const ends = async (...want) => {
    if (await a.writing()) await a.press('Escape');
    for (let quiet = 0; quiet < 6; await a.react(150)) {
      if (!await waits()) quiet++; else { quiet = 0; await a.evaluate('window.answers.shift()()'); }
    }
    const read = (/** @type {string} */ of) =>
      a.evaluate(`${of}.blocks.map((block) => block.heading ?? block.text)`);
    const why = [], page = await a.words(), document = await read('editor.section'), stored = await read('stored');
    if (!same(page, want)) why.push('the page');
    if (!same(document, want)) why.push('the document');
    if (!same(stored, want)) why.push('what is stored');
    return { why, page, document, stored };
  };
  /** The page says so. @param {RegExp} what */
  const told = async (what) => what.test((await a.told()).join('\n')) ? [] : ['the page does not say why'];
  return { waits, answer, seen, told, ends };
}

/** @param {string} name @param {string} host
 * @param {(a: Author, at: ReturnType<typeof there>) => Promise<string[]>} act gives what is wrong before the end
 * @param {string[]} want @returns {Case} */
const embedded = (name, host, act, want) => ({ name: `in somebody else’s page, ${name}`, at: 'app', async run(a) {
  const page = await embedHost(a.server.breaks);
  try {
    await a.send('Page.navigate', { url: `${page.url}?host=${host}&hold` });
    must(await soon(() => a.evaluate('window.ready === true').catch(() => false), 20000), 'the page does not open');
    const at = there(a), why = await act(a, at), end = await at.ends(...want);
    return { ...end, why: [...new Set([...why, ...end.why])] };
  } finally { page.close(); }
} });
/** The first step is on its way. @param {Author} a @param {ReturnType<typeof there>} at @param {string} words */
const step = async (a, at, words) => {
  await a.open('p1');
  await a.type(words);
  if (!await soon(async () => await at.waits() === 1)) throw new Refused('no step is sent');
};

/** @type {Case[]} */
export const EMBEDDED = [
  embedded('four paragraphs are written before the host has answered the first', 'acceptor', async (a, at) => {
    await step(a, at, ' abcdefgh\nijklmnop\nqrstuvwx\nyzABCDEFGH');
    const why = await at.seen('abcdefgh', 'ijklmnop', 'qrstuvwx', 'yzABCDEFGH');
    if (!await a.writing()) why.push('the text is closed');
    must(await at.waits() === 1, 'more than one step is on its way');
    return why;
  }, [TITLE, `${ONE} abcdefgh`, 'ijklmnop', 'qrstuvwx', 'yzABCDEFGH', TWO]),
  embedded('the host answers in the middle of a word', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\ndeg');
    await a.press('ArrowLeft');
    await at.answer();
    const why = await a.writing() ? [] : ['the text is closed'];
    await a.type('f');
    return [...why, ...await at.seen('defg')];
  }, [TITLE, `${ONE} abc`, 'defg', TWO]),
  embedded('the host refuses the step, and the author writes on', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\ndef\ngh');
    await at.answer(true);
    const why = await at.seen('abc', 'def', 'gh');
    await a.type('i');
    return why;
  }, [TITLE, `${ONE} abc`, 'def', 'ghi', TWO]),
  embedded('another text is pressed before the host has answered', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\n');
    await a.pressOn(a.block('h1'), 2, 5);
    await a.react();
    const why = await a.writing() ? ['two texts are open'] : [];
    await a.type('x');
    why.push(...await at.told(/being saved\. Write here in a moment/));
    await at.answer();
    if (!await a.opens()) return [...why, 'the text does not open'];
    await a.press('End');
    await a.type(' def');
    return why;
  }, [`${TITLE} def`, `${ONE} abc`, TWO]),
  embedded('a letter is being composed when the host answers', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\nTea ');
    const compose = (/** @type {string} */ text) => a.send('Input.imeSetComposition',
      { text, selectionStart: text.length, selectionEnd: text.length });
    await compose('に');
    await at.answer();
    await compose('にほ');
    await a.send('Input.insertText', { text: '日本' });
    await a.type(' too');
    return [];
  }, [TITLE, `${ONE} abc`, 'Tea 日本 too', TWO]),
  embedded('the host changes the layout before it has answered', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\ndeg');
    await a.press('ArrowLeft');
    await a.evaluate(`editor.frame = 'compact'`);
    await a.react();
    const why = await a.writing() ? [] : ['the text is closed'];
    await a.type('f');
    return [...why, ...await at.seen('defg')];
  }, [TITLE, `${ONE} abc`, 'defg', TWO]),
  embedded('a heading that is written anew is refused first', 'acceptor', async (a, at) => {
    await a.open('h1');
    await a.press('a', CTRL);
    await a.type('New title\nSecond');
    await at.answer(true);
    return at.seen('New title', 'Second');
  }, ['New title', 'Second', ONE, TWO]),
  embedded('a host with contract 0.1 refuses the step', 'accept', async (a, at) => {
    await step(a, at, ' abc\ndef');
    await at.answer(true);
    return [...await at.waits() ? ['it is sent again'] : [], ...await at.seen('abc', 'def')];
  }, [TITLE, `${ONE} abc`, 'def', TWO]),
  embedded('a letter is typed while a paragraph is being deleted', 'acceptor&loose', async (a, at) => {
    await a.open('p2');
    await a.press('a', CTRL);
    await a.press('Backspace');
    await a.press('Backspace');
    must(await at.waits() === 1, 'no step is sent');
    await a.type('x');
    return at.told(/being saved/);
  }, [TITLE, ONE]),
  embedded('the host refuses to delete a paragraph, and the author writes on', 'acceptor&loose', async (a, at) => {
    await a.open('p2');
    await a.press('a', CTRL);
    await a.press('Backspace');
    await a.press('Backspace');
    await at.answer(true);
    const why = await at.told(/Press Backspace to retry/);
    await a.type('hello');
    return [...why, ...await at.seen('hello')];
  }, [TITLE, ONE, 'hello']),
  embedded('the host refuses the step, and then changes the layout', 'acceptor', async (a, at) => {
    await a.open('h1');
    await a.type(' b');
    await a.pressOn(a.block('p1'), 1, 5);
    await at.answer(true);
    await a.evaluate(`editor.frame = 'compact'`);
    await a.react();
    const why = [...await at.waits() ? ['it is sent again'] : [], ...await at.seen(`${TITLE} b`)];
    await a.open('h1');
    await a.type(' f');
    return why;
  }, [`${TITLE} b f`, ONE, TWO]),
  embedded('two paragraphs are on their way, and the author goes back to them', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\ndef');
    await at.answer(true);
    await a.press('Escape');
    must(await at.waits() === 1, 'no step is sent');
    await a.type('g');
    await a.press('z', CTRL);
    return at.told(/being saved/);
  }, [TITLE, `${ONE} abc`, 'def', TWO]),
  embedded('Undo in the empty text after an answer', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\n');
    await at.answer();
    await a.press('z', CTRL);
    return [];
  }, [TITLE, ONE, TWO]),
  embedded('one Undo takes back all that was written before the answer', 'acceptor', async (a, at) => {
    await step(a, at, ' abc\ndef\ngh');
    await a.press('Escape');
    await at.answer();
    await at.answer();
    const why = await at.seen('abc', 'def', 'gh');
    await a.evaluate('editor.undo()');
    return why;
  }, [TITLE, `${ONE} abc`, TWO]),
];
