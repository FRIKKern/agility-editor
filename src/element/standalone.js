import { barUndo, mountUndoKeys } from '../chrome/bar.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { mountBlockInspector } from '../chrome/block-inspector-row.js';
import { mountCheckSkip } from '../chrome/check-skip.js';
import { fitPreviews, mountPreviewDock } from '../chrome/preview-dock.js';
import { mountHeader, mountMore } from '../chrome/standalone-header.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountSurfaceSwitch } from '../chrome/surface-switch.js';
import { mountViewport } from '../chrome/viewport-mount.js';
import { mountWritingPage } from '../chrome/writing-page.js';
import { BpAgility } from './bp-agility.js';
import { mountBlockPalette } from './palette-say.js';
import { mountWholePage } from './whole-page.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility && editor.contract === '0.1') {
  // As the bar takes it: after Reset, ⌘Z out of the canvas runs Undo reset too, and ⌘⇧Z then redoes the reset
  // (standalone-reset.js).
  mountUndoKeys(document, () => barUndo(editor), () => barUndo(editor, 'redo'));
  /** @type {import('../chrome/standalone-proof.js').ShowIssue} */
  let showIssue = (id) => { editor.focusBlock(id); };
  /** Check page's image load probe, from the surface switch. */
  let checkImages = async () => {};
  mountMore(document);
  mountWholePage(document, editor);
  await bootStandalone(editor, [
    { id: 'block-inspector', mount: (ctx) => mountBlockInspector(ctx) },
    // Go to Check page: the first Tab stop after the canvas, at the inspector's top, before the block's fields.
    { id: 'check-skip', mount: ({ doc, inspector }) => { mountCheckSkip(doc, inspector); } },
    {
      id: 'binding',
      mount({ editor: el, details, setFields, onBusy }) {
        const binding = mountBindingPanel(el, details, { onFields: setFields });
        onBusy((busy) => busy ? binding.sync() : binding.setFields(el.fields ?? []));
        return binding.load;
      },
    },
    // The open preview sits under the header, by the switch, before the canvas (preview-dock.js).
    {
      id: 'surface-switch',
      mount({ doc, nav, inspector, editor: canvas }) {
        if (!nav) return;
        const dock = mountPreviewDock(canvas, inspector);
        const surfaces = mountSurfaceSwitch(nav, dock, canvas, doc.getElementById('proof-surfaces'), inspector);
        fitPreviews(dock, canvas);
        showIssue = surfaces.showProofIssue;
        checkImages = surfaces.checkImages;
        return ({ section, fields, values }) => surfaces.sync(section, fields, values);
      },
    },
    // The surface switch joins the nav after More, before the palette trigger; the header then lays the nav out.
    { id: 'block-palette', mount: (ctx) => { mountBlockPalette(ctx); } },
    { id: 'header', mount: (ctx) => { mountHeader(ctx); } },
    // The viewport tools share the editor's own bar with Undo and Redo, right over the canvas.
    {
      id: 'viewport',
      mount({ editor }) {
        mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') ?? undefined, stay: true });
      },
    },
    // Last: it puts the bar's row in order, and looks at what View says.
    { id: 'writing-page', mount({ doc, editor }) { mountWritingPage(doc, editor); } },
  ], (id, onBack, fix) => showIssue(id, onBack, fix), () => checkImages());
}
