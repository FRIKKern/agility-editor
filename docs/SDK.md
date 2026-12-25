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

## A scene behind the page

An app that draws a scene of its own behind the page, such as a map or a room, can let the author see it while writing.
Put the scene, and the container you mount in, in an element of your own. The finished page can have the same around it.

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
come meanwhile share one save. It starts when the first is over and takes the page as it is then. Each promise tells
how its own save ended, so a save that failed is heard by the one who asked for it. `app.unsaved` stays true until
everything is stored, and also while a number typed under Layout isn't applied. A save doesn't take that number, so
`while (app.unsaved) await app.save()` never ends while one stands: ask `app.dirty` instead. A signal ends only its own
caller's waiting; the save stops once all who wait for it have given up. `app.reopen()` still rejects while a save is on
its way or waits.

Mount and reopen read the draft, or the published page when it has no draft. `app.published` is true for the published
page, so you can tell the author which one they see.

### A page that has no draft

Opening it stores nothing. The first save of a change makes the draft, and `app.published` turns false. The published
page stays as it is until someone publishes. A save without a change stores nothing. It only reads the page, and rejects
as a conflict when someone else has been there. Only the changed section, `fields` or `values` is sent, so what the
editor doesn't know stays as Barkpark has it.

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
| Save a draft | `POST writeUrl`, on `/v2025-02-19/data/mutate` | a patch on `drafts.<id>` |
| Rehearse the first save | `POST tryUrl`, on `/v1/data/mutate?dryRun=true` | a patch on `<id>`, `dryRun: true` |
| First save | `POST firstUrl`, on `/v1/data/mutate` | a patch on `<id>` |

Never send a patch on `<id>` to `writeUrl`: on that route it changes the published page. Every patch must keep its
`ifRevisionID`. `draftWrite(routes, url, rev, set)` builds the body for one of the three save addresses and refuses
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

**When someone else saved first,** the save rejects with a `DraftConflict` that has their revision on `error.rev`, when
Barkpark told it. So does every later save, so an app that saves by itself must stop. Without `error.rev` the author may
still press Save: Barkpark didn't name another version, and a save always names the one it starts from, so it writes
over nobody. Say that the page changed elsewhere until their version is open, also when the author has undone
everything: `app.unsaved` may then be false, and leaving is free, but the page isn't "Saved". The only way on is to open
their version, and **discard can't be undone**, not by Undo either. Ask the author first. Then the editor hands over
what it held in the same step as it opens theirs, with everything the author wrote until then, and you put it beside the
page to read and copy from. `besideIt` is an element of your own next to the editor's container, not in it. Keep it on
the page until `done()` is called:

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

What is typed in a panel but not added or applied, such as the title of a new field, isn't in the page yet, and goes
when the page is opened again. `app.unsaved` doesn't count what stands beside the page, except numbers typed under
Layout. Your own navigation has to ask about the rest too.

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
holds the server's own text. A refused save has `error.toFix` in the same form, a limited one has `error.retryAfter` in
seconds, and `error.unconfirmed` means the save may have reached Barkpark although no answer came back.
Put either `text` in the page as text, never as HTML. The editor doesn't retry by itself.

Warn before the page is left only while something is unsaved. `app.unsaved` is true for edits that aren't saved, for
words in an editor that is still open, for a number typed under Layout that isn't applied, valid or not, while a changed
page is on its way, and after a save nobody confirmed. An edit undone during a save still counts until the answer
comes, as Barkpark may have stored it. `app.dirty` counts only the edits, and `app.typing` only the words in an open
editor, so don't say "Saved" from one of them alone. The answer is worked out when you ask.

A save doesn't take a number that isn't applied, so `app.unsaved` can still be true when everything else is saved. Only
the author can apply the number or put the old one back. So never save again and again until `app.unsaved` is false:
save when `app.dirty` is true, or after a save nobody confirmed.

`app.setViewport()` to the other view treats such a number as when the author changes the view: one that can be used
goes into the page as one undo step, so `app.dirty` may turn true, and one that can't be used is named in the editor's
bar and goes. Call it when the author asks for the other view. From a timer it can apply a number that is half typed.

`bp-agility:unsaved` is emitted once each time `app.typing` or `app.unsaved` turns, also when a save's answer turns it.
While a number that isn't applied keeps `app.unsaved` true, it is still emitted for the rest: when there is something to
save, and when all of that is saved. It is also emitted when the first such number is typed and when the last one is
gone, even if `app.unsaved` stays true because of something else, and when "Edit paragraph" closes after a save was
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
has what was thrown away as `discarded`. A number typed under Layout that isn't applied stops it too, also when nothing
else is unsaved. A save doesn't take the number: the author applies it or puts the old one back. With `discard` the
number goes, and isn't in `discarded`. Ask `app.unsaved` first.

After an uncertain `store.save(snapshot)` on a `barkparkDraft` handle, call
`const { landed, draft } = await store.reconcile(snapshot)` with the attempted snapshot and a fresh signal if needed.
This reads once without writing. A newer revision with matching sections, fields and values returns the server draft.
Otherwise you get the original snapshot and revision. A mismatch cannot rule out a later writer or a pending commit.
Keep any subsequent local edits separate.

## Edit rich text alone

This headless entry uses the workspace's paragraph operations and history without a DOM, layout or drag code.
It supports one portable paragraph with italic and link marks. Ranges use textarea offsets, with an exclusive end.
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
