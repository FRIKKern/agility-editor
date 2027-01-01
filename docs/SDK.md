# Agility editor SDK

Use Node 22.12 or newer. Run `npm ci` and `npm pack --pack-destination <output-directory>` in this checkout.
In the host project, run `npm install ./agility-editor-0.0.0.tgz` with the resulting file. The package is private.
It includes the pinned BarkUI runtime and installs offline. Keep it off the registry.

## Mount a workspace

The editor's buttons and menus are BarkUI parts. In an app with a bundler, the first three imports load them with their
styles. Without a bundler, leave those three out and let `editorAssets()` do it (see [Run Paper](#run-paper)).
An app that already loads BarkUI leaves out the two `parts` lines, and loads these parts itself: `button`,
`segmented-control`, `select`, `toolbar`, `text-field`, `textarea`, `popover`, `checkbox` and `dialog`. Without
`popover`, View in the editor's bar can't open. The console names those that aren't loaded 2 seconds after the page.

```js
import '@agility/editor/parts';
import '@agility/editor/parts.css';
import '@agility/editor/css';
import { mountAgilityEditor } from '@agility/editor';

const app = await mountAgilityEditor(document.querySelector('main'), { section, fields, values });
app.editor.select([section.blocks[0].id]);
app.setViewport('compact');
app.undo();
app.redo();
await app.save();
await app.reopen();
app.destroy();
```

Pass a section of your own, as [below](#a-whole-section), or omit the options for an empty page: a title and
a text without words. The editor draws "Title" and "Start writing" there. They are never in `app.editor.section`, and
focus stays with your app: the author's first click puts the cursor there. A `section` or `barkpark` that is there but
empty, such as `{ section: undefined }`, is refused when no page is given. So is a field without a
name, a title and a type of its own: `string`, `text`, `portableDoc`, `image`, `url`, `boolean` or `number`. Local
saves last for the lifetime of the mount. Select a paragraph to edit links, change its lead style or fill it from a
field. Layout edits affect the selected frame. Use `wide`, `compact` or a preset pixel width. The element emits
`bp-agility:ops` after each committed edit.

What the editor's bar says is shown at the edge of the window, or of the part of your app that scrolls with the editor,
while the bar is out of sight. It lies over your page and moves nothing. It stands clear of a bar of your own that is
`fixed` or `sticky` there, and of the root's `scroll-padding-top` where that is given in px.

A container holds one editor, and a second mount there is refused. Call `app.destroy()` on the first one before you
mount the next. To be able to give up a mount before it is ready, as a framework may in development, pass a `signal`
in the options and abort it: the mount rejects and leaves nothing.

## A whole section

A section holds blocks and says where each one stands. This is all it needs:

```js
const section = {
  type: 'section', id: 's1',
  blocks: [ // In the order they are read. Each has an id of its own.
    { id: 'h1', type: 'heading', level: 1, heading: 'A day by the sea' },
    { id: 'p1', type: 'paragraph', text: 'Take the first boat.' },
  ],
  layout: {
    mode: 'place', article: true, relations: [],
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { // The wide page and the phone.
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 2, 21] }, p1: { area: [2, 5, 3, 21] } } },
      compact: { cols: 8, places: { h1: { area: [1, 1, 2, 9] }, p1: { area: [2, 1, 3, 9] } } },
    },
  },
};
```

`area` is the grid lines the block stands between, counted from 1: top, left, bottom, right. A section that can't be
read is refused, and `error.message` names up to three places and what should be there.

`article: true` is for text in one column: a block that is moved up or down changes places with the next one, and no
move with the keys or by dragging lays it over another. A block that is made larger can still cover the next one, and so
can one that gets its row or column typed in under Layout. The editor then says what it covers. Without `article`,
blocks move freely and can cover each other.

## Heading sizes

You can give each heading level one size and one line height, for the whole page. Give the same `headings` to the editor
and to the finished page, and a heading has the same size in both, also inside another block:

```js
const headings = {
  h1: { size: 'clamp(2rem, 1.25rem + 3vw, 5rem)', line: 1.05 },
  h2: { size: 'clamp(1.5rem, 1.2rem + 1.2vw, 2.5rem)', line: 1.15 },
};
const app = await mountAgilityEditor(container, { section, headings });
```

On the finished page it is `renderPageShape(page, { headings })`, and in the same way for `loadSitePath`.

- `size` is a length in `px`, `rem` or `vw`, and can have `clamp()`, `min()`, `max()` and `calc()`. `line` is a number
  from 0.5 to 3. A level, or a part, that you leave out keeps Agility's own look.
- `vw` in the editor is the width of the page the author sees: with the phone's page in a wide window, the sizes are
  those a phone shows. On the finished page it is the width of the window. If your app has a sidebar beside the page,
  the headings there are as large as if the page filled the window, and can differ from the editor.
- Agility holds its own sizes down where a page is narrow and the reader's text is large. It doesn't do that with yours.
  Use `rem` in them, so that they grow with the reader's text size, and try the narrowest page: a word too long for the
  line is broken.
- Anything else is refused, and nothing of it gets into a page. The editor isn't mounted, and `error.message` says which
  value it is and what it should be. The finished page isn't drawn, and its answer is a `500` that says the same.
- The author chooses a heading's level, and has no size to set for one heading. The size goes with the level, also for
  the title of a Hero.
- Emails and the Terminal don't take these sizes. They look as before.

They are options of `mountAgilityEditor`. An editor you put together from [parts](#use-individual-parts) doesn't have
them.

## A scene behind the page

An app that draws a scene of its own behind the page, such as a map or a room, can let the author see it while writing.
Put the scene, and the container you mount in, in an element of your own. The
[finished page](#draw-a-page-for-visitors) can have the same around it.

```html
<div class="page" data-color-scheme="dark">
  <div class="scene" aria-hidden="true"></div>
  <main></main>
</div>
```

These rules come after `@agility/editor/css`:

```css
.page { isolation: isolate; color: var(--ui-foreground); --agility-paper: transparent; }
.page > .scene { position: fixed; inset: 0; z-index: -1; }
.page > .scene::after { content: ""; position: absolute; inset: 0; background: var(--ui-background); opacity: 0.8; }
.page bp-agility { background: transparent; --agility-ground: var(--ui-background); }
.page [data-slot=agility-workspace] > :not(bp-agility),
.page [data-slot=agility-bar] { background: var(--ui-background); }
```

- `--agility-paper` is the page's paper, in the editor and on the finished page. `transparent` takes it away.
- `--agility-ground` is a solid color, for the editor only. The line round a chosen block, the dots of its handle, and
  the line or the frame that shows where a block lands get an edge of it. In light, words that are carried lie on it,
  and without it they can't be told from what is under them. In dark they lie on a solid sheet a little lighter than
  the page, with or without it. Leave it out on a page without a scene: then nothing changes.
- The last rule gives the panels beside the page and the editor's bar a ground. In an app the bar has none of its own,
  and what it says to the author would lie on the scene.

**Light or dark is yours to choose,** since the scene doesn't follow the reader's system. Set `data-color-scheme` on
`.page`, and `scheme` on the editor, which follows the system until you do. The `color` in the first rule gives the
words in the panels and on the finished page the ink of that choice. Without it they keep the body's, which follows the
system, and dark words can land on a dark ground.

**The veil** is `.scene::after`. It belongs on the scene. In `--agility-paper`, a half see-through color would be laid
on once more by each block. Over any scene, the page's ordinary ink keeps 7:1 with an opacity of 0.69 in light and 0.8
in dark, and 4.5:1 with 0.55 and 0.67. Captions are paler: they keep 5.5:1 in light and 6:1 in dark at 0.8. A calm scene
needs less. These numbers are for BarkUI's own colors.

**The scene is a picture while the author writes.** The editor lies over it and takes the presses, and `inert` keeps the
Tab key out of it. Letters still reach your listeners on the window, so leave alone what comes from the editor:

```js
const app = await mountAgilityEditor(container, { section, fields, values });
app.editor.scheme = 'dark';
scene.inert = true;
addEventListener('keydown', event => {
  if (!event.composedPath().includes(container)) moveScene(event);
});
```

A dialog can stand outside the container, so let the scene rest while one is open. To fill the screen, ask it for
`document.documentElement`, so that the scene comes along.

## Barkpark pages

Instead of initial content, pass the settings for a page in Barkpark. Use the page id without the `drafts.` prefix.

```js
const app = await mountAgilityEditor(container, {
  barkpark: { origin, workspace, project, dataset, id, token: () => session.accessToken() },
});
await app.save(); // Optionally pass an AbortSignal. From a button: () => app.save().
```

You can call `app.save()` as often as you like, also while a save is on its way: the author may write on. All calls that
come meanwhile share one save. It starts when the first is over and takes the page as it is then. Each promise tells how
its own save ended, so a save that failed is heard by the one who asked for it. When the first one ends well, nothing is
left to save and “Edit paragraph” isn't open, those who waited get its answer, and nothing more is sent. `app.unsaved`
stays true until everything is stored, and also while a number typed under Layout isn't applied, or the name or title of
a new field isn't added. A save takes neither, so `while (app.unsaved) await app.save()` never ends while one stands:
ask `app.dirty` instead. A signal ends only its own caller's waiting; the save stops once all who wait for it have given
up. `app.reopen()` still rejects while a save is on its way or waits.

Mount and reopen read the draft, or the published page when it has no draft. `app.published` is true for the published
page, so you can tell the author which one they see.

### A page that has no draft

Opening it stores nothing. The first save of a change makes the draft, and `app.published` turns false. The published
page stays as it is until someone publishes. A save without a change stores nothing. It only reads the page, and rejects
as a conflict when someone else has been there. But when an earlier first save got no answer, the next one can make a
draft also when the author has undone the change, so that the lost one can't come after it. Only the changed section,
`fields` or `values` is sent, so what the editor doesn't know stays as Barkpark has it.

The first save is two requests. The first one is a rehearsal (`dryRun=true`) that stores nothing and tells which
document Barkpark would store. When it isn't a draft, the type has `liveEdit` and a save would be published at once.
Then nothing is saved, and `error.message` says why. If someone made a draft or published since the page was opened,
theirs stands and the save rejects as a conflict. So does every later save, until the page is opened again. After a
save without an answer, the next one reads the page before it sends anything. If an answer ever says that something
else than the draft was stored, that mount sends nothing more. If no answer came, and the words are on the published
page without a draft, the save rejects and says so, and nothing more is sent before the page is opened again.

**If your host passes requests on to Barkpark,** let these four through unchanged, address, query and body, and refuse
the rest. `draftRoutes(settings)` from `@agility/editor/barkpark` returns the addresses.

| Request | Address | Holds |
|---|---|---|
| Read | `GET readUrl` | |
| Save a draft | `POST writeUrl`, on `/v2025-02-19/data/mutate/<dataset>` | a patch on `drafts.<id>` |
| Rehearse the first save | `POST tryUrl`, on `/v1/data/mutate/<dataset>?dryRun=true` | a patch on `<id>`, `dryRun: true` |
| First save | `POST firstUrl`, on `/v1/data/mutate/<dataset>` | a patch on `<id>` |

Never send a patch on `<id>` to `writeUrl`: on that route it changes the published page. Every patch must keep its
`ifRevisionID`. If you turn on [`saveKeys`](#when-the-answer-to-a-save-is-lost), let the header `Idempotency-Key` through
on `writeUrl` too. `draftWrite(routes, url, rev, set)` builds the body for one of the three save addresses and refuses
anything else. If your host refuses the first save, the author is told that nothing was saved. No other route is tried.

The first save works with Barkpark v0.2.42 and newer. Before v0.2.44, Barkpark also stores the `_type` that a read adds
to blocks in the section you changed, as it does for every save of a draft.

**If you call the handle yourself,** `load()` from `barkparkDraft` returns a published page with `draft: false`, where it
used to reject. Keep `draft: false` on what you pass to `store.save()` for the first save. That is how the handle knows
to make a draft. Pass on what each save returns: after the first one it has `draft: true`.

### Publishing

An author can publish the page in two presses: a step that says what a publish does, and the press. It needs Barkpark
v0.2.44, which **no Barkpark server in use has yet**. [PUBLISHING.md](PUBLISHING.md) says how to put it in your app.

### Saving a draft

Save patches the first section, retaining later sections, fields and values
in one revision-checked mutation. Apply paragraph edits before saving. A failed save leaves the local history
intact.

#### When the answer to a save is lost

The connection can drop after Barkpark has stored a save. The next save then names an old version, and rejects as a
[conflict](#when-someone-else-has-saved), though perhaps nobody else was there. `error.message` says so: the other
version may be a save of the author's own that got no answer, or somebody else's. Show that sentence, and don't say that
somebody else changed the page. Nothing is sent again by itself, and the way on is to copy the words and open the page
again. Once the page is fetched again, or a save is confirmed, the lost save is forgotten, and a later conflict says
that the page changed elsewhere. After a fetch that can still be the lost save: it was stored after the page was opened,
or the author wrote on during the fetch, so that their page was kept.

Put `saveKeys: true` beside `token` in `barkpark` to have it found out instead. A save of a draft then has a key of its
own, in the header `Idempotency-Key`. **Let the header through before you turn it on:**

- **The editor talks to Barkpark itself:** nothing to do. Barkpark allows the header. But a page on another origin can't
  read Barkpark's `Idempotency-Committed` (below). After a save that was stored and then failed, the author is asked to
  save again and to copy the words, until the page is opened again.
- **Your server passes requests on, on the same origin as the page:** pass the header on, unchanged. If your server
  drops it, nothing is written over, but after a lost answer the author can be told that the page changed elsewhere,
  though nobody else was there, and may have to save once more. If it refuses a request that has the header, nothing
  can be saved.
- **Your server is on another origin than the page:** add `Idempotency-Key` to its `Access-Control-Allow-Headers`
  first. If it isn't there, the browser stops **every** save, and it looks like a lost connection.

Leave `saveKeys` out if you can't do that. No header is sent then, and saves work as they always have. Send the answer's
header `Idempotency-Committed` back too, and name it in `Access-Control-Expose-Headers` on another origin. It says that
a save was stored although the answer is an error.

After a lost answer, the next save first sends the lost one again: the same key, content and version. Barkpark answers
what it answered the first time, and stores nothing twice. If the lost one never got there, this one is stored. It can't
be stored over anybody else's, as it names the version it was for. Then the page is read:

- **It is at that version, and nothing was changed since:** the save resolves.
- **It is at that version, and the author has written on:** the save rejects, and `error.message` says that the last save
  is in Barkpark and what came after it isn't yet. The **next** save stores that. `app.unsaved` stays true.
- **It is at another version:** somebody else has saved, also when the words are the same. The save rejects as a
  conflict, as below.
- **Still no answer:** `error.unconfirmed` is true, and nobody is blamed. The next save asks again. At the third time in
  vain, `error.message` asks the author to copy the words. When the author has to sign in, or wait, it says that instead.

A save can be too big for the line and your time limit, or your server can fail on just that one. So after three times in
vain, also those that your `AbortSignal` ended, a page that has been changed since is sent as it is now, with a key of
its own. A page that hasn't is sent again as before. The new save names the same version as the lost one, and Barkpark
stores only one save for a version. So neither can be stored over the other, or over anybody else's, whichever comes
first. If the new one is stored, the save resolves, and the lost one is refused when it comes.

If the new one is refused, the page is at another version, and that may be the lost one's. Then `error.unconfirmed` is
true, `error.rev` is that version, and `error.message` says that it may be the author's own save or somebody else's. The
next save asks for the lost one again, and then it is known. If it still can't be known, the way on is to copy the words
and open the page again, so offer that here too, as below. The editor keeps the last five saves without an answer. With
more than that, such a refusal can be a `DraftConflict` with the same words.

Barkpark remembers a key for 24 hours, for one access token. After that, or with a new token, the author is told once too
often that the page changed. Nothing is written over. The first save of a page that has no draft has no key: it is
[found again in its own way](#a-page-that-has-no-draft), and if that save was lost, the next one has no key either. That
goes for types with `liveEdit` too, as they have no drafts. When a **new** save is answered without a version, the page
is read at once, and the same words count as the author's. When a repeat is, the save rejects as a conflict.

#### When someone else has saved

**When someone else saved first,** the save rejects with a `DraftConflict` that has their revision on `error.rev`, when
Barkpark told it. An app that saves by itself must stop. The author can still press Save if neither `error.rev` nor
`error.reopen` is set. After a lost answer to a first save, `error.reopen` means the page must be opened again even
when Barkpark named no version. A save always names the version it starts from, so it writes
over nobody. Show `error.message`, which after a lost answer can say that the version may be the author's own, until
that version is open, also when the author has undone everything: `app.unsaved` may then be false, and leaving is free,
but the page isn't "Saved". The only way on is to open their version, and **discard can't be undone**, not by Undo
either. Ask the author first. Then the editor hands over what it held in the same step as it opens theirs, with
everything the author wrote until then, and you put it beside the page to read and copy from. `besideIt` is an element
of your own next to the editor's container, not in it. Keep it on the page until `done()` is called:

```js
async function openTheirs() { // The author has said yes.
  // The place comes first. Without one, nothing is thrown away.
  if (!besideIt.isConnected) throw new Error('There is no place beside the page yet.');
  const place = besideIt.appendChild(document.createElement('section'));
  const { discarded } = await app.reopen({ discard: true, signal: AbortSignal.timeout(30_000) }).catch(error => {
    place.remove();
    throw error;
  });
  // These words are stored nowhere, so leaving the page asks for as long as they stand here.
  const stay = event => event.preventDefault();
  addEventListener('beforeunload', stay);
  const keep = () => { if (!place.isConnected) document.body.append(place); }; // `besideIt` was taken away.
  keep();
  const mine = await mountAgilityEditor(place, discarded).catch(() => {
    place.textContent = JSON.stringify(discarded, null, 2); // Raw, but every word is there to copy.
  });
  keep();
  return function done() { // The author has copied what is worth keeping.
    mine?.destroy();
    place.remove();
    removeEventListener('beforeunload', stay);
  };
}
```

Don't copy `app.editor` yourself beforehand: what the author writes after the copy is in neither editor. `app.reopen`
rejects, and the author's page stands, while a form is open, when the author writes on as their version is fetched,
and at the time limit, also when your `token` or `request` never answers. A text box stays open until their version
comes. Show `error.message` and let the author try again. Without a limit, an answer that never comes holds up every
later save. An app that saves by itself is refused a save while the page is opened.

What is typed in a panel but not added or applied isn't in the page yet. `app.unsaved` counts numbers typed under Layout
and the name and title of a new field, also one that waits at another block, and `app.reopen()` rejects while one
stands. A type that is only picked for a new field isn't counted, and goes when the page is opened again.

If someone publishes the page while the author writes in its draft, the next save finds no draft and stores nothing. The
page is then read once, and its sections, fields and values are compared with what the author started from. The title
isn't compared: a new one stays, also in the new draft. When all three are the same, the save rejects, `error.message`
says so, `error.hear` is true and `app.published` turns true. Every save that was asked for by then rejects with it. The
**next** one makes a new draft, as for [a page that has no draft](#a-page-that-has-no-draft). An app that saves by
itself must stop after this message until the author writes or saves. It also settles an earlier save without an answer:
nothing of it is in Barkpark now, and `app.unsaved` counts it no longer. When any of the three differs, or there is a
new draft, the save rejects as a conflict, as above. All of this goes for a draft that somebody deleted too.

A save that resolves is saved. If the page breaks a field rule that Barkpark doesn't enforce for drafts, the resolved
draft has `toFix`: `text` says which field, why and what to do, and `blocks` lists the `{ id, name }` to go to with
`app.editor.focusBlock(id)`. Show it calmly, as something to fix before publishing. It is gone after a save without
findings. Treat a save that rejects as not saved. Its `error.message` can be shown to the author as it is, and never
holds the server's own text. A refused save has `error.toFix` in the same form when Barkpark says which field is wrong,
so ask if it is there. A limited one has `error.retryAfter` in seconds, and `error.unconfirmed` means the save may have
reached Barkpark although no answer came back. Put either `text` in the page as text, never as HTML. The editor doesn't
retry by itself.

Warn before the page is left only while something is unsaved. `app.unsaved` is true for edits that aren't saved, for
words in an editor that is still open, for a number typed under Layout that isn't applied, valid or not, for the name or
title of a new field that isn't added, while a changed page is on its way, and after a save nobody confirmed. It is
also true when a save or a publish has given the page a new `rev` and a move or a new size made on the canvas before
that still waits for your `accept` ([SEAMS.md](SEAMS.md#accepting-edits-in-02)). A move that waits while the page
keeps its `rev` is not counted. An edit
undone during a save still counts until the answer comes, as Barkpark may have stored it. `app.dirty` counts only the
edits, and `app.typing` only the words in an open editor, so don't say "Saved" from one of them alone. The answer is
worked out when you ask.

A save doesn't take a number that isn't applied, or a new field that isn't added, so `app.unsaved` can still be true
when everything else is saved. Only the author can apply it or take it back. So never save again and again until
`app.unsaved` is false: save when `app.dirty` is true, or after a save nobody confirmed.

`app.setViewport()` to the other view treats such a number as when the author changes the view: one that can be used
goes into the page as one undo step, so `app.dirty` may turn true, and one that can't be used is named in the editor's
bar and goes. Call it when the author asks for the other view. From a timer it can apply a number that is half typed.

`bp-agility:unsaved` is emitted once each time `app.typing` or `app.unsaved` turns, also when a save's answer turns it.
While such a number or field keeps `app.unsaved` true, it is still emitted for the rest: when there is something to
save, and when all of that is saved. It is also emitted when the first of either kind is typed and when the last one
is gone, even if `app.unsaved` stays true because of something else, and when "Edit paragraph" closes after a save was
refused because it was open.

An app that saves by itself can run `while (app.dirty) await app.save()` on this event and on `bp-agility:ops`, so that
it asks `app.dirty` again each time `save()` answers. Catch a save that rejects outside the loop: that ends the loop,
and the author's next edit tries again. After a `DraftConflict` it must stop, as above.

Closing the tab, a reload and another address all ask through `beforeunload`. Your own navigation doesn't: ask
`app.unsaved` before you call `app.destroy()`, which cancels a save on its way. A phone may close a tab without asking.
The editor sets no time limit on a save. Pass an `AbortSignal` with one, or a save without an answer never settles.
Remove the listener when you destroy the editor.

```js
const warn = event => { if (app.unsaved) event.preventDefault(); };
addEventListener('beforeunload', warn);

function close() {
  removeEventListener('beforeunload', warn);
  app.destroy();
}
```

An editor you put on the canvas takes part with one attribute on its own element: `data-agility-unsaved="true"` while
it holds changes that aren't in the document, and `"false"` while it doesn't. Set `"false"` when it opens and keep the
attribute until it closes. No event is needed, so formatting by keyboard counts too.

Reopen starts a new history. It refuses unsaved changes unless you pass `{ discard: true }`, as above. The answer then
has what was thrown away as `discarded`. A number typed under Layout that isn't applied, or a new field that isn't
added, stops it too, also when nothing else is unsaved. A save takes neither, so with an edit beside them the message
asks for the save first, and then tells the author what to do with the rest. With `discard` they go, and aren't in
`discarded`. Ask `app.unsaved` first: it is also true after a save without an answer, and that doesn't stop a reopen
once the edit is undone.

After an uncertain `store.save(snapshot)` on a `barkparkDraft` handle, call
`const { landed, draft } = await store.reconcile(snapshot)` with the attempted snapshot and a fresh signal if needed.
This reads once without writing. A newer revision with matching sections, fields and values returns the server draft.
Otherwise you get the original snapshot and revision. A mismatch cannot rule out a later writer or a pending commit.
Keep any subsequent local edits separate.

## Edit rich text alone

This headless entry uses the workspace's paragraph operations and history without a DOM, layout or drag code.
It supports one portable paragraph with italic and link marks. Ranges use textarea offsets, with an exclusive end.
Opening and `setText` convert `\r\n` and lone `\r` to `\n`, so `serialize()` can differ from the input even
without an edit (use the first serialized result as your baseline).
Pass an empty URL to remove a link. A range that begins or ends inside an emoji takes all of it. What else a link says,
such as its `title`, is kept until the link gets another address. Reopening restores content and starts a fresh history.

```js
import { createRichTextEditor } from '@agility/editor/rich-text';

const text = createRichTextEditor('Visit');
text.setText('Visit the coast');
text.toggleItalic(10, 15);
text.setLink(10, 15, 'https://example.org/coast');
text.undo();
text.redo();
const saved = JSON.stringify(text.serialize());
const reopened = createRichTextEditor(JSON.parse(saved));
```

## Use individual parts

Here you save the page yourself. While a save is on its way, set `draft-saving="save"` on `<bp-agility>`, and remove it
after the answer: the author writes on meanwhile, so save again if a `bp-agility:ops` has come. Never set `readOnly` for
that. It is a lock: no other text opens, and what the author finishes waits in its text.
When you lift the lock, the binding panel is ready for the block chosen while the page was locked.

An app that also keeps the words, other people's changes or Undo itself has `bp-agility:text`, `editor.receive()` and the
attribute `app-undo`, all in [SEAMS.md](SEAMS.md#taking-somebody-elses-change). `receive()` answers `writing` also when a
text or form is only open on a block that the change names, with nothing written in it. Keep the change, and hand it
over again right after a `bp-agility:select` or `bp-agility:ops`, and every second or so besides: a text that is closed
without a change tells nothing. Right after is `setTimeout(again)` in the listener. In the listener itself the editor
isn't done with the step yet, and `receive()` answers `saving`.

```js
import { BpAgility } from '@agility/editor/element'; // Registers <bp-agility> in a DOM.
import { barkparkDraft } from '@agility/editor/barkpark';
import { mountBindingPanel } from '@agility/editor/fields';
import { mountViewport } from '@agility/editor/layout';

const store = barkparkDraft(settings);
const draft = await store.load();
const editor = document.createElement('bp-agility');
editor.section = draft.section;
container.append(editor);
const panel = mountBindingPanel(editor, sidebar, {
  fields: draft.fields, values: draft.values, onFields: list => { editor.fields = list; },
});
const viewport = mountViewport(editor);
```

A field marked `readOnly` is refused in **Edit paragraph** and when a block's words are put in it, and one marked
`required` can't be emptied there. Neither is a lock: Undo, and a change of `seo` above `seo.title`, can still change it.

## Draw a page for visitors

This entry draws a page as HTML and CSS, on your server or in a build. It needs no DOM and doesn't load the
editor's canvas, history or panels. `section` is the one from [A whole section](#a-whole-section).

```js
import { escapeHtml, loadSitePath, renderPageShape } from '@agility/editor/render';

const asDocument = (title, css, html) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><style>${css}</style></head>
<body>${html}</body>
</html>`;

// One page that you have.
const drawn = renderPageShape({
  id: 'home', draft: false, rev: '1', updatedAt: null, sections: [section], fields: [],
  readingOrder: section.blocks.map(block => block.id), // With more sections: all their blocks, in order.
});
if (drawn.status !== 200) throw new Error(JSON.stringify(drawn.findings));
const page = asDocument(drawn.title, drawn.css, drawn.html);

// One path of a site.
const site = {
  type: 'site', id: 'my-site', baseUrl: 'https://example.org',
  pages: [{ id: 'home', path: '/', title: 'A day by the sea', sections: [section] }],
  redirects: [{ from: '/home', to: '/', status: 301 }],
};
const answer = await loadSitePath(site, '/');
if (answer.kind === 'refused') throw new Error(answer.body);
const body = answer.kind === 'page' ? asDocument(answer.title, answer.css, answer.body) : answer.body;
const response = new Response(body || null, { status: answer.status, headers: answer.headers });
```

Neither function throws. A page or site that can't be read is answered with status 422, and nothing of it is drawn:
`findings` lists each fault with its `path` and a `message`. `renderPageShape(null)` and a path the site doesn't have
are 404. `loadSitePath` also answers `/sitemap.xml` and the site's redirects, and `kind` says which it is: `page`,
`redirect`, `sitemap`, `missing` or `refused`.

A page in `site` without `sections` is drawn empty, unless you pass `{ config }` as the third argument, with `apiUrl`,
`dataset`, `apiVersion`, `perspective` and, if you need it, `token`. Then it is read from Barkpark by its `id`, and a
Barkpark that fails is answered with 500 or 502. Keep the token on the server.

When a block takes its words from a field, use `renderPageShape` and give it the page's `fields` and `values`.
`loadSitePath` doesn't use the values yet. On its pages such a block shows its `binding.fallback`, and is missing
without one.

Both functions take `frame` as an option: `renderPageShape(page, { frame })`. `loadSitePath` takes them all, beside
`config`:

- `frame`: `'wide'` or `'compact'` draws that layout at every width. Without it, the page's width decides.
- `fetch`: a function to read from Barkpark with, instead of the global `fetch`.
- `drafts`: `true` draws the pages marked `draft: true` in `site`, and with `false` they are 404. Without it, they are
  drawn only when `config` has another `perspective` than `published`.
- `mount`: the path your app serves the site under, such as `/site`. Pass the whole path, `/site/about`. Redirects
  within the site stay under it. One to another site, and the links in the page, are left as they are. So are
  the addresses in `sitemap.xml`: the site's `baseUrl` and the page's path, without `mount`.

The page takes its colours from BarkUI's `--ui-` properties, such as `--ui-foreground`, `--ui-background`,
`--ui-primary` and `--ui-primary-foreground`. If your site doesn't load BarkUI's styles, set them on `:root`.

Only these three names are meant for apps. The markup and CSS inside the answers can change with any version, so don't
build on their attributes or class names, or on the package's inner files.

## Run Paper

From the checkout, run `npm run paper` and open `http://127.0.0.1:4174/` on the test host. Set `PORT` to change
the port. The server starts with a linked paragraph and a second paragraph in memory. Choose **Ingress** as the
field title and `ingress` as its name. On the second paragraph, pick that field and keep the existing value.

Paper accepts both `home` and `drafts.home` for `BARKPARK_PAGE_ID`. Its status line starts with **Published page** until
the first save has made a draft, and with **Barkpark draft** after that. The first save says **Saved, not published**:
readers still see the published page.

Paper autosaves 350 ms after a committed change. Apply or cancel the paragraph preview first. Save retries a failed
write. After a refused or lost save, `#status` says so until a save succeeds, and leaving the page warns. After somebody
else's version it sends nothing more by itself, and it says so until **Reopen** or a reload has brought that version.
When Barkpark limits saves, the next automatic one waits as long as it asked.
At 1440 px the inspectors sit alongside the canvas. At 390 px they stack below it.
For headless checks, set the width before opening the page, wait for `#status[data-state=ready]` and check
`bp-agility[frame]` for `wide` or `compact`. After an edit, wait for `data-state` on `#status` to be `saved` or `error`.

For a live test, supply all six environment variables to the server process on a trusted test host.
Use `BARKPARK_URL` (origin), `BARKPARK_WORKSPACE`, `BARKPARK_PROJECT`, `BARKPARK_DATASET`, `BARKPARK_PAGE_ID`
and a narrowly scoped `BARKPARK_TOKEN`. The loopback server keeps the token server-side. Do not expose it publicly.
The Node helper `editorAssets()` from `@agility/editor/server` supplies the import map, BarkUI bootstrap and CSS
through `html(template)` at the `<!-- barkui -->` marker. A page without the marker is refused, so send only pages with
an editor through it. Serve its `read(path)` results as `{ type, body }`.
