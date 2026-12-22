# Publishing from the editor

Publishing takes two presses. The first one asks Barkpark what readers have now, and publishes nothing. The second one
makes the whole saved draft public.

**No Barkpark server in use supports it yet:** it needs v0.2.44, which can review a publish. On an older one
`reviewPublish()` rejects, says that the author can publish in Barkpark instead, and sends no publish.

```js
import { mountPublishPanel } from '@agility/editor';
mountPublishPanel(app, sidebar); // Has both presses. Or build your own:
const review = await app.reviewPublish(); // Publishes nothing.
await app.publish(review); // Only when the author presses.
```

## Your check comes first

Nothing is published before this very version has passed your check. An edit makes the answer void, so check again after
each save.

```js
app.editor.proofProvider = async ({ rev }) => ({ rev, status: await myCheck(rev) ? 'pass' : 'fail', laws: [] });
await app.editor.proof();
```

The panel tells the author to use Check page. If your app has no such button, say something else instead:
`{ checkFirst: 'We can’t check pages here yet.' }`.

## Starter words come first too

A block from + Block starts with words such as “Write a heading”, and an Action with a link to `https://example.com/`.
Readers would get them as they stand. So nothing is published while a block has them. `app.publishBlock` says how many
blocks are left and what the first one holds, and `app.publishFix` lists them as `{ id, name }`, with `field: 'href'`
when only the link is left. The panel has a button that goes to the first. An author who means exactly those words has
to write something else. Only what readers would see counts.

## What a review holds

| Field | What it says |
|---|---|
| `first` | Readers can't see the page now |
| `replaced` | Someone else published since the page was opened. A publish replaces theirs |
| `before`, `after` | The page readers have, or `null`, and the page they would get |

`after` is the whole draft, also what the editor doesn't show. The panel says so, but doesn't list what is different.
If you show anything from it, put it in as text.

## When it isn't published

Both methods reject with an `error.message` for the author and an `error.reason`.

| Reason | What to do |
|---|---|
| `unsaved`, `unchecked` | Save or check the page first |
| `nothing` | Readers already see this page |
| `changed` | Someone else changed the page. Reload it |
| `outdated` | Ask for a new review |
| `to-fix` | Starter words are left, or the page breaks Barkpark's rules. `error.toFix` says where |
| `forbidden`, `unsupported` | It can't be done from here |
| `failed` | Try again later |
| `unconfirmed` | No answer came. The page may be public |

**Say "nothing was published" only from `error.message`.** After a publish without an answer nobody knows, and
`app.publishUnconfirmed` is true. It stays true until Barkpark has been asked, which happens before the next review,
publish or save. If the page has changed since, it stays true until the page is loaded again or saved. Every message
starts with what is known.

`app.publishBlock` is what to do before the page can be published, or `''`. Never call `publish` from
a timer, a retry or an autosave.

Pressed while the page is being saved or opened, both methods wait for that first, and are then about the page as it is.

`mountPublishPanel(app, sidebar, { onPublished })` calls `onPublished` once for each publish from the panel, when it is
known to have worked and the published version is the one shown. That may be later: by Ask Barkpark, a reopen or a save.
If the author has written on and saved a new draft before anyone knew, it isn't called.

In your own panel, `app.publishLanded` says the same, for as long as that version is shown. Don't work it out from
`app.published`: that may be somebody else's version. Read it again on `bp-agility:reopen` from `app.editor`, which
comes when a reopen has ended, also one that failed, and when a save or a press finds out that the publish worked.

## If your host passes requests on

Let three more through. `publishRoutes(settings)` from `@agility/editor/barkpark` returns the addresses.

| Request | Address |
|---|---|
| Review | `POST reviewUrl` |
| Publish | `POST publishUrl` |
| What became of a publish without an answer | `GET rowsUrl` |

`publishWrite(routes, url, rev, review)` builds the bodies.
