# Agility editor SDK

Use Node 22.12 or newer. Run `npm ci` and `npm pack --pack-destination <output-directory>` in this checkout.
In the host project, run `npm install ./agility-editor-0.0.0.tgz` with the resulting file. The package is private.
It includes the pinned BarkUI runtime and installs offline. Keep it off the registry.

## Mount a workspace

Load the BarkUI parts and styles in your host. The Paper server in the checkout shows
the no-build option. For a host with CSS imports, use the layout stylesheet as follows.

```js
import { mountAgilityEditor } from '@agility/editor';
import '@agility/editor/css';

const app = await mountAgilityEditor(document.querySelector('main'), { section, fields, values });
app.editor.select([section.blocks[0].id]);
app.setViewport('compact');
app.undo();
app.redo();
await app.save();
await app.reopen();
app.destroy();
```

Pass an existing section or omit the options for a starter. Local saves last for the lifetime of the mount.
Select a paragraph to edit links, change its lead style or fill it from a field. Layout edits affect the selected
frame. Use `wide`, `compact` or a preset pixel width. The element emits `bp-agility:ops` after each committed edit.

## Barkpark drafts

Instead of initial content, pass the settings for an existing draft. Use the page id without the `drafts.` prefix.

```js
const app = await mountAgilityEditor(container, {
  barkpark: { origin, workspace, project, dataset, id, token: () => session.accessToken() },
});
await app.save(); // Optionally pass an AbortSignal.
```

Mount and reopen read the draft. Save patches the first section, retaining later sections, fields and values
in one revision-checked mutation. Apply paragraph edits before saving. A failed save leaves the local history
intact. A conflict exposes the current revision on `error.rev`.

A save that resolves is saved. If the page breaks a field rule that Barkpark doesn't enforce for drafts, the resolved
draft has `toFix`: `text` says which field, why and what to do, and `blocks` lists the `{ id, name }` to go to with
`app.editor.focusBlock(id)`. Show it calmly, as something to fix before publishing. It is gone after a save without
findings. Treat a save that rejects as not saved. Its `error.message` can be shown to the author as it is, and never
holds the server's own text. A refused save has `error.toFix` in the same form, a limited one has `error.retryAfter` in
seconds, and `error.unconfirmed` means the save may have reached Barkpark although no answer came back.
Put either `text` in the page as text, never as HTML. The editor doesn't retry by itself.

Warn before the page is left only while something is unsaved. `app.unsaved` is true for edits that aren't saved, for
words in an editor that is still open, while a changed page is on its way, and after a save nobody confirmed. An edit
undone during a save still counts until the answer comes, as Barkpark may have stored it. `app.dirty` counts only the
edits, and `app.typing` only the words in an open editor, so don't say "Saved" from one of them alone. The answer is
worked out when you ask. `bp-agility:unsaved` is emitted once each time `app.typing` or `app.unsaved` turns, also when
a save's answer turns it.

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

Reopen starts a new history and refuses unsaved changes unless you explicitly call `app.reopen({ discard: true })`.

After an uncertain `store.save(snapshot)` on a `barkparkDraft` handle, call
`const { landed, draft } = await store.reconcile(snapshot)` with the attempted snapshot and a fresh signal if needed.
This reads once without writing. A newer revision with matching sections, fields and values returns the server draft.
Otherwise you get the original snapshot and revision. A mismatch cannot rule out a later writer or a pending commit.
Keep any subsequent local edits separate.

## Edit rich text alone

This headless entry uses the workspace's paragraph operations and history without a DOM, layout or drag code.
It supports one portable paragraph with italic and link marks. Ranges use textarea offsets, with an exclusive end.
Pass an empty URL to remove a link. Reopening restores content and starts a fresh history.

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

## Run Paper

From the checkout, run `npm run paper` and open `http://127.0.0.1:4174/` on the test host. Set `PORT` to change
the port. The server starts with a linked paragraph and a second paragraph in memory. Choose **Ingress** as the
field title and `ingress` as its name. On the second paragraph, pick that field and keep the existing value.

Paper accepts both `home` and `drafts.home` for `BARKPARK_PAGE_ID`.

Paper autosaves 350 ms after a committed change. Apply or cancel the paragraph preview first.
Save retries a failed write. After a refused or lost save, `#status` says so until a save succeeds, and leaving the
page warns. When Barkpark limits saves, the next automatic one waits as long as it asked.
At 1440 px the inspectors sit alongside the canvas. At 390 px they stack below it.
For headless checks, set the width before opening the page, wait for `#status[data-state=ready]` and check
`bp-agility[frame]` for `wide` or `compact`. After an edit, wait for `data-state` on `#status` to be `saved` or `error`.

For a live test, supply all six environment variables to the server process on a trusted test host.
Use `BARKPARK_URL` (origin), `BARKPARK_WORKSPACE`, `BARKPARK_PROJECT`, `BARKPARK_DATASET`, `BARKPARK_PAGE_ID`
and a narrowly scoped `BARKPARK_TOKEN`. The loopback server keeps the token server-side. Do not expose it publicly.
The Node helper `editorAssets()` from `@agility/editor/server` supplies the import map, BarkUI bootstrap and CSS
through `html(template)` at the `<!-- barkui -->` marker. Serve its `read(path)` results as `{ type, body }`.
