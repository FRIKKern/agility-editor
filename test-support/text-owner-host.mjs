// What an app of its own does with the editor (docs/TEXT-OWNER.md): it opens another page, stops a save, or takes the
// editor away. Run in the Paper app's window, beside Paper's own editor, over answers that the case decides.
import { ONE, sectionOf, TITLE, TWO } from './text-owner-author.mjs';

/** @typedef {import('./text-owner-saving.mjs').Case} Case */
/** Runs in the window: `mount` opens an editor over a store in memory; its saves answer when `answers` says so. */
const HOST = `(async () => {
  const { mountAgilityEditor } = await import('@agility/editor');
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const host = document.body.appendChild(document.createElement('section'));
  /** A page in memory. @param {string} id */
  const store = (id, section) => {
    const page = { id, draft: true, rev: 'r1', updatedAt: null, sections: [section], fields: [], values: {},
      readingOrder: section.blocks.map((block) => block.id) };
    const at = { page, after: 0, abort: undefined, asked: false, wait: undefined };
    at.options = { origin: location.origin, workspace: 'w', project: 'p', dataset: 'test', id, token: () => 't',
      request: async (url, init) => {
        if (init.method !== 'POST') return Response.json({ result: at.page });
        const { patch } = JSON.parse(init.body).mutations[0];
        at.page = { ...at.page, ...patch.set, rev: at.page.rev + 'x',
          readingOrder: patch.set.sections.flatMap((each) => each.blocks.map((block) => block.id)) };
        const { rev } = at.page;
        at.asked = true;
        await (at.wait ?? sleep(at.after));
        at.abort?.();
        return Response.json({ results: [{ rev }] });
      } };
    return at;
  };
  const words = (section) => section.blocks.map((block) => block.heading ?? block.text);
  const write = (editor, id, text) => editor.apply({ op: 'patch-block', id, set: { text } });
  return { mountAgilityEditor, sleep, host, store, words, write };
})()`;

/** @param {string} name @param {any} data
 * @param {string} code gets `HOST`'s parts and `data`, and returns what is wrong
 * @returns {Case} */
const hosted = (name, data, code) => ({ name, at: 'app', run: async (a) => a.evaluate(`(async () => {
  const { mountAgilityEditor, sleep, host, store, words, write } = await ${HOST}, data = ${JSON.stringify(data)};
  ${code} })()`) });

const page = (/** @type {string} */ title) => sectionOf([{ id: 'h1', type: 'heading', level: 1, heading: title },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO }]);

/** @type {Case[]} */
export const HOSTED = [
  hosted('a save’s answer comes after another page is opened', { one: page(TITLE), two: page('Another page') }, `
    const one = store('one', data.one), two = store('two', data.two), why = [];
    let answer = () => {};
    one.wait = new Promise((done) => { answer = done; });
    const first = await mountAgilityEditor(host, { barkpark: one.options });
    write(first.editor, 'p1', 'Written on the first page');
    const saved = first.save().then(() => '', () => '');
    while (!one.asked) await sleep(10);
    first.destroy();
    const second = await mountAgilityEditor(host, { barkpark: two.options });
    const before = JSON.stringify([words(second.editor.section), second.editor.rev]);
    answer();
    await saved;
    await sleep(500);
    if (JSON.stringify([words(second.editor.section), second.editor.rev]) !== before) why.push('the page');
    if (second.unsaved) why.push('leaving asks with nothing to lose');
    if (words(one.page.sections[0])[1] !== 'Written on the first page') why.push('what is stored');
    second.destroy();
    return { why };`),
  // The app stops a save right after it was stored, at every small step there is. The author had taken the words back.
  hosted('a save is stopped just after the page was stored', { one: page(TITLE) }, `
    const wrong = [];
    for (let turns = 0; turns < 40; turns++) {
      const one = store('one', structuredClone(data.one)), stop = new AbortController();
      const app = await mountAgilityEditor(host, { barkpark: one.options });
      one.after = 20;
      let left = turns;
      const next = () => left-- ? queueMicrotask(next) : stop.abort();
      one.abort = next;
      write(app.editor, 'p1', 'Written and stored');
      const saved = app.save(stop.signal).then(() => 'saved', () => 'stopped');
      app.undo();
      const how = await saved, differs = words(one.page.sections[0])[1] !== words(app.editor.section)[1];
      if (differs && !app.unsaved) wrong.push(turns + ' ' + how);
      app.destroy();
    }
    return { why: wrong.length ? ['leaving does not ask'] : [], wrong };`),
  // docs/SDK.md: save() may be called as often as the app likes.
  hosted('an app that saves after every change', { one: page(TITLE) }, `
    const one = store('one', data.one), why = [], refused = [], saves = [];
    const app = await mountAgilityEditor(host, { barkpark: one.options });
    one.after = 80;
    app.editor.addEventListener('bp-agility:ops', () => {
      saves.push(app.save().catch((error) => refused.push(error.message)));
    });
    for (let i = 1; i <= 6; i++) { write(app.editor, 'p1', 'Written ' + i); await sleep(25); }
    while (saves.length) await saves.shift();
    if (words(one.page.sections[0])[1] !== 'Written 6') why.push('what is stored');
    if (app.unsaved) why.push('leaving asks with nothing to lose');
    if (refused.length) why.push('a save is refused');
    app.destroy();
    return { why, refused, stored: words(one.page.sections[0]) };`),
  hosted('a save fails while the next one waits', { one: page(TITLE) }, `
    const one = store('one', data.one), why = [], { request } = one.options;
    let posts = 0;
    one.options.request = async (url, init) => {
      if (init.method !== 'POST' || ++posts > 1) return request(url, init);
      await sleep(80);
      return Response.json({ error: { code: 'validation_failed', message: 'Too long' } }, { status: 422 });
    };
    const app = await mountAgilityEditor(host, { barkpark: one.options });
    const save = () => app.save().then(() => 'saved', () => 'failed');
    write(app.editor, 'p1', 'Written first');
    const first = save();
    await sleep(20);
    write(app.editor, 'p2', 'Written next');
    const ends = await Promise.all([first, save(), save()]);
    const [, ...stored] = words(one.page.sections[0]);
    if (ends.join() !== 'failed,saved,saved') why.push('the wrong one hears that it failed');
    if (stored.join() !== 'Written first,Written next') why.push('what is stored');
    if (posts !== 2) why.push('it is sent again');
    app.destroy();
    return { why, ends, stored, posts };`),
  hosted('an app that chooses Compact before it mounts the width tools', { one: page(TITLE) }, `
    const { mountViewport } = await import('@agility/editor/layout');
    const editor = document.createElement('bp-agility');
    editor.frame = 'compact';
    host.append(editor);
    editor.section = data.one;
    const tools = mountViewport(editor);
    await sleep(300);
    const frame = editor.frame;
    tools.destroy();
    editor.remove();
    return { why: frame === 'compact' ? [] : ['the view does not stay'], frame };`),
];
