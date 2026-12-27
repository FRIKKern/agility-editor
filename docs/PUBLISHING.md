# Publishing from the editor

Publishing takes two presses. The first one asks Barkpark what readers have now, and publishes nothing. The second one
makes the whole saved draft public.

**No Barkpark server in use supports it yet:** it needs v0.2.44, which can review a publish. On an older one
`reviewPublish()` rejects, tells the author to look the page over in Barkpark before publishing it there, and sends no
publish.

```js
import { mountPublishPanel } from '@agility/editor';
const panel = mountPublishPanel(app, sidebar); // Has both presses. Or build your own:
const review = await app.reviewPublish(); // Publishes nothing.
await app.publish(review); // Only when the author presses.
```

The panel stays on the page after `app.destroy()`. Take it away with `panel.destroy()`.

## Your check comes first

Nothing is published before this very version has passed your check. An edit makes the answer void, so check again after
each save.

```js
app.editor.proofProvider = async ({ rev }) => ({ rev, status: await myCheck(rev) ? 'pass' : 'fail', laws: [] });
await app.editor.proof();
```

The panel tells the author to use Check page. If your app has no such button, say something else instead:
`{ checkFirst: 'We can’t check pages here yet.' }`.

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
| `unsaved`, `unchecked` | What the message says: save or check the page, write its title, apply the numbers typed under Layout, or add the new field that was begun |
| `nothing` | Readers already see this page |
| `changed` | Someone else changed the page. Reload it |
| `outdated` | Ask for a new review |
| `to-fix` | The page breaks Barkpark's rules. `error.toFix` says where |
| `forbidden`, `unsupported` | It can't be done from here |
| `failed` | Try again later |
| `unconfirmed` | No answer came. The page may be public |

`unsaved` is for unsaved words, for a number under Layout that isn't applied, and for the name or title of a new field
that isn't added. More than one can be there at once. The message is then about the number first, then the field, then
the words. `app.dirty` is false when only a number or a field is left, so it alone doesn't tell which it is. Show the
author the message.

**Say "nothing was published" only from `error.message`.** After a publish without an answer nobody knows, and
`app.publishUnconfirmed` is true. It stays true until Barkpark has been asked, which happens before the next review,
publish or save. If the page has changed since, it stays true until the page is loaded again or saved. Every message
starts with what is known.

`app.publishBlock` is what to do before the page can be published, in one sentence, or `''`. Never call `publish` from
a timer, a retry or an autosave.

Pressed while the page is being saved or opened, both methods wait for that first, and are then about the page as it is.

`mountPublishPanel(app, sidebar, { onPublished })` calls `onPublished` once for each publish from the panel, when it is
known to have worked and the published version is the one shown. That may be later: by Ask Barkpark, a reopen or a save.
If the author has written on and saved a new draft before anyone knew, it isn't called.

In your own panel, `app.publishLanded` says the same, for as long as that version is shown. Don't work it out from
`app.published`: that may be somebody else's version. Read it again on `bp-agility:reopen` from `app.editor`. It comes
when a reopen has ended, also one that failed, and when a save or a press finds out that the publish worked. It also
comes when a save rejects with `error.hear` ([SDK.md](SDK.md#saving-a-draft)).

## If your host passes requests on

Let three more through. `publishRoutes(settings)` from `@agility/editor/barkpark` returns the addresses.

| Request | Address |
|---|---|
| Review | `POST reviewUrl` |
| Publish | `POST publishUrl` |
| What became of a publish without an answer | `GET rowsUrl` |

`publishWrite(routes, url, rev, review)` builds the bodies.
