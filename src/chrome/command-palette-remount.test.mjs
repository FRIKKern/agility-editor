import { deepEqual, equal } from 'node:assert/strict'
import { once } from 'node:events'
import { after, test } from 'node:test'
import { createBarkPaletteFixture, openPalette } from '../../test-support/command-palette.mjs'
import { createChromeButton } from './button.js'

const { document, mount, close, overlay } = await createBarkPaletteFixture()
after(close)
const { stack } = globalThis[Symbol.for('ui-sdk.layers@2')]

async function waitForLayer(p) {
	// BarkUI loads its sheet binder asynchronously before it installs the layer.
	if (!stack.some(({ el, active }) => el === p.panel && active())) {
		await once(p.root, 'openchangecomplete', { signal: AbortSignal.timeout(5000) })
	}
}

function dialog(parent, container) {
	const root = document.createElement('ui-dialog')
	const panel = document.createElement('ui-dialog-content')
	const { host, slot: button, setDisabled } = createChromeButton(document, 'Dialog action', () => {})
	setDisabled(false)
	root.setAttribute('modal', 'false')
	root.setAttribute('container', container)
	panel.append(host)
	root.append(panel)
	parent.append(root)
	return { root, panel, button }
}

const surface = (p, mode) => mode === 'sheet' ? p.panel.parentElement : p.panel

for (const entry of ['trigger', 'API']) {
	test(`${entry} open rejects a manually moved sheet after a no-op selector change and an ID swap`, async (t) => {
		const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), unused = overlay(t, 'unused')
		const p = await mount(t, 'sheet', (root) => root.setAttribute('container', '#alpha'))
		openPalette(p, entry)
		p.panel.setAttribute('container', '#beta')
		await Promise.resolve()
		const viewport = p.panel.parentElement
		equal(viewport.parentNode, beta)

		p.panel.setAttribute('container', 'div#beta')
		equal(viewport.parentNode, beta)
		beta.id = 'previous'
		unused.id = 'beta'
		unused.append(viewport)
		equal(p.backdrop.parentNode, alpha)
		equal(p.key('Enter'), false)
		p.row.click()
		equal(p.escape(p.box), false)
		p.dismiss.click()
		equal(p.isOpen(), true)
		deepEqual(p.calls, [])
		await Promise.resolve()
		equal(p.key('Enter'), false)
	})

	for (const mode of ['portal', 'sheet']) {
		for (const [attribute, value] of [['initial-focus', 'auto'], ['final-focus', 'auto']]) {
			test(`${entry} open keeps ${mode} ownership after a replacement and a ${attribute} update`, async (t) => {
				const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
				const p = await mount(t, mode, (root, panel) => {
					root.setAttribute('container', '#alpha')
					panel.setAttribute('container', '#beta')
				})
				openPalette(p, entry)
				await Promise.resolve()
				const content = surface(p, mode)
				equal(content.parentNode, beta)
				const replacement = beta.cloneNode(false)
				beta.replaceWith(replacement)
				t.after(() => replacement.remove())
				p.panel.setAttribute(attribute, value)
				equal(surface(p, mode), content)
				equal(content.parentNode, replacement)
				equal(p.backdrop.parentNode, alpha)
				equal(p.escape(p.box), true)
				equal(p.isOpen(), false)
			})
		}

		test(`${entry} open inherits the enclosing portal via an empty ${mode} content selector`, async (t) => {
			const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), gamma = overlay(t, 'gamma')
			const outer = dialog(document.body, '#gamma')
			t.after(() => outer.root.remove())
			const p = await mount(t, mode, (root, panel) => {
				root.setAttribute('container', '#alpha')
				panel.setAttribute('container', '#beta')
			})
			outer.root.api.setOpen(true)
			outer.panel.append(p.root)
			openPalette(p, entry)
			await waitForLayer(p)
			const content = surface(p, mode)
			equal(content.parentNode, beta)
			p.panel.setAttribute('container', '')
			equal(content.parentNode, gamma)
			equal(p.backdrop.parentNode, alpha)
			equal(p.escape(p.box), true)
			equal(p.isOpen(), false)
			equal(outer.root.api.isOpen(), true)

			openPalette(p, entry)
			equal(content.parentNode, gamma)
			await waitForLayer(p)
			p.panel.removeAttribute('container')
			equal(content.parentNode, alpha)
			equal(p.escape(p.box), true)
			equal(p.isOpen(), false)
			equal(outer.root.api.isOpen(), true)
		})

		for (const nested of ['grandchild', 'shadow child']) {
			test(`${entry} open Escape reaches a portaled ${nested} after a ${mode} remount`, async (t) => {
				const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
				const gamma = overlay(t, 'gamma'), delta = overlay(t, 'delta')
				const p = await mount(t, mode, (root) => root.setAttribute('container', '#alpha'))
				const host = document.createElement('div')
				p.panel.append(host)
				openPalette(p, entry)
				equal(p.backdrop.parentNode, alpha)
				const parent = nested === 'shadow child' ? host.attachShadow({ mode: 'open' }) : host
				const child = dialog(parent, '#gamma')
				await Promise.resolve()
				child.root.api.setOpen(true)
				equal(child.panel.parentNode, gamma)
				const focused = nested === 'grandchild' ? dialog(child.panel, '#delta') : child
				await Promise.resolve()
				if (focused !== child) focused.root.api.setOpen(true)
				equal(focused.panel.parentNode, nested === 'grandchild' ? delta : gamma)

				p.root.setAttribute('container', '#beta')
				p.panel.setAttribute('initial-focus', 'auto')
				equal(p.backdrop.parentNode, beta)
				equal(stack.at(-1).el, mode === 'portal' ? p.panel : focused.panel)
				focused.button.focus()
				equal(document.activeElement, focused.button)
				equal(p.escape(focused.button), true)
				equal(focused.root.api.isOpen(), false)
				equal(p.isOpen(), true)
				if (nested === 'grandchild') {
					equal(child.root.api.isOpen(), true)
					child.button.focus()
					equal(p.escape(child.button), true)
					equal(child.root.api.isOpen(), false)
				}
				equal(p.escape(p.box), true)
				equal(p.isOpen(), false)
			})
		}
	}
}
