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

for (const [entry, action, swap] of [['trigger', 'Enter', true], ['API', 'Escape', false]]) {
	test(`${entry} reopen handles ${action} after a sheet ${swap ? 'ID swap' : 'closed override change'}`, async (t) => {
		const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
		const destination = swap ? overlay(t, 'unused') : beta
		const p = await mount(t, 'sheet', (root, panel) => {
			root.setAttribute('container', '#alpha')
			if (!swap) panel.setAttribute('container', '#alpha')
		})
		openPalette(p, entry)
		await waitForLayer(p)
		const viewport = p.panel.parentElement
		equal(viewport.parentNode, alpha)
		if (swap) {
			p.panel.setAttribute('container', '#beta')
			equal(viewport.parentNode, beta)
			beta.id = 'previous'
			destination.id = 'beta'
		}

		equal(p.escape(p.box), true)
		equal(p.isOpen(), false)
		if (!swap) p.panel.setAttribute('container', '#beta')
		openPalette(p, entry)
		await waitForLayer(p)
		equal(p.panel.parentNode, viewport)
		equal(viewport.parentNode, destination)
		equal(p.backdrop.parentNode, alpha)
		if (swap) equal(p.key('Enter'), true)
		else equal(p.escape(p.box), true)
		equal(p.isOpen(), false)
		const expected = swap ? ['switch-surface:email'] : []
		deepEqual(p.calls.map(({ id }) => id), expected)
	})
}

test('trigger reopen rejects an immediate manual move of a reused sheet viewport', async (t) => {
	const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), replacement = overlay(t, 'unused')
	const p = await mount(t, 'sheet', (root, panel) => {
		root.setAttribute('container', '#alpha')
		panel.setAttribute('container', '#beta')
	})
	openPalette(p, 'trigger')
	await waitForLayer(p)
	const viewport = p.panel.parentElement
	equal(p.escape(p.box), true)
	openPalette(p, 'trigger')
	equal(viewport.parentNode, beta)
	beta.id = 'previous'
	replacement.id = 'beta'
	replacement.append(viewport)
	equal(p.backdrop.parentNode, alpha)
	equal(p.key('Enter'), false)
	p.row.click()
	equal(p.escape(p.box), false)
	p.dismiss.click()
	equal(p.isOpen(), true)
	deepEqual(p.calls, [])
})

for (const [entry, action] of [['trigger', 'manual move'], ['API', 'Enter']]) {
	test(`${entry} open handles ${action} after a BarkUI sheet move and an ID swap`, async (t) => {
		const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), unused = overlay(t, 'unused')
		const p = await mount(t, 'sheet', (root) => root.setAttribute('container', '#alpha'))
		openPalette(p, entry)
		await waitForLayer(p)
		const viewport = p.panel.parentElement
		equal(viewport.parentNode, alpha)
		p.panel.setAttribute('container', '#beta')
		equal(viewport.parentNode, beta)
		beta.id = 'previous'
		unused.id = 'beta'
		equal(p.backdrop.parentNode, alpha)

		if (action === 'manual move') {
			unused.append(viewport)
			equal(p.key('Enter'), false)
			equal(p.escape(p.box), false)
			p.row.click()
			p.dismiss.click()
			equal(p.isOpen(), true)
			deepEqual(p.calls, [])
			return
		}
		equal(p.key('Enter'), true)
		equal(p.isOpen(), false)
		equal(p.backdrop.parentNode, p.root)
		deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email'])
	})
}

test('trigger open rejects a manually moved sheet after a no-op selector change and an ID swap', async (t) => {
	const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), unused = overlay(t, 'unused')
	const p = await mount(t, 'sheet', (root) => root.setAttribute('container', '#alpha'))
	openPalette(p, 'trigger')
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

test('trigger open keeps portal ownership after a replacement and an initial-focus update', async (t) => {
	const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
	const p = await mount(t, 'portal', (root, panel) => {
		root.setAttribute('container', '#alpha')
		panel.setAttribute('container', '#beta')
	})
	openPalette(p, 'trigger')
	await Promise.resolve()
	const content = p.panel
	equal(content.parentNode, beta)
	const replacement = beta.cloneNode(false)
	beta.replaceWith(replacement)
	t.after(() => replacement.remove())
	p.panel.setAttribute('initial-focus', 'auto')
	equal(p.panel, content)
	equal(content.parentNode, replacement)
	equal(p.backdrop.parentNode, alpha)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
})

test('trigger open inherits the enclosing portal via an empty portal content selector', async (t) => {
	const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), gamma = overlay(t, 'gamma')
	const outer = dialog(document.body, '#gamma')
	t.after(() => outer.root.remove())
	const p = await mount(t, 'portal', (root, panel) => {
		root.setAttribute('container', '#alpha')
		panel.setAttribute('container', '#beta')
	})
	outer.root.api.setOpen(true)
	outer.panel.append(p.root)
	openPalette(p, 'trigger')
	await waitForLayer(p)
	const content = p.panel
	equal(content.parentNode, beta)
	p.panel.setAttribute('container', '')
	equal(content.parentNode, gamma)
	equal(p.backdrop.parentNode, alpha)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
	equal(outer.root.api.isOpen(), true)

	openPalette(p, 'trigger')
	equal(content.parentNode, gamma)
	await waitForLayer(p)
	p.panel.removeAttribute('container')
	equal(content.parentNode, alpha)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
	equal(outer.root.api.isOpen(), true)
})

test('trigger open Escape reaches a portaled shadow child after a portal remount', async (t) => {
	const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
	const gamma = overlay(t, 'gamma')
	const p = await mount(t, 'portal', (root) => root.setAttribute('container', '#alpha'))
	const host = document.createElement('div')
	p.panel.append(host)
	openPalette(p, 'trigger')
	equal(p.backdrop.parentNode, alpha)
	const parent = host.attachShadow({ mode: 'open' })
	const child = dialog(parent, '#gamma')
	await Promise.resolve()
	child.root.api.setOpen(true)
	equal(child.panel.parentNode, gamma)
	await Promise.resolve()

	p.root.setAttribute('container', '#beta')
	p.panel.setAttribute('initial-focus', 'auto')
	equal(p.backdrop.parentNode, beta)
	equal(stack.at(-1).el, p.panel)
	child.button.focus()
	equal(document.activeElement, child.button)
	equal(p.escape(child.button), true)
	equal(child.root.api.isOpen(), false)
	equal(p.isOpen(), true)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
})

for (const attach of ['before', 'after']) {
	test(`trigger portal Escape reaches a shadow child opened by property, attached ${attach}`, async (t) => {
		overlay(t, 'alpha')
		const beta = overlay(t, 'beta'), gamma = overlay(t, 'gamma')
		const p = await mount(t, 'portal', (root) => root.setAttribute('container', '#alpha'))
		const host = p.panel.appendChild(document.createElement('div'))
		const addChild = () => dialog(host.attachShadow({ mode: 'open' }), '#gamma')
		const early = attach === 'before' ? addChild() : undefined
		await Promise.resolve()
		openPalette(p, 'trigger')
		await waitForLayer(p)
		const child = early ?? addChild()
		await Promise.resolve()
		let changes = 0
		child.root.addEventListener('openchange', () => changes++)
		child.root.open = true
		equal(changes, 0)
		equal(child.panel.parentNode, gamma)
		p.root.setAttribute('container', '#beta')
		p.panel.setAttribute('initial-focus', 'auto')
		equal(p.panel.parentNode, beta)
		child.button.focus()
		equal(document.activeElement, child.button)
		equal(p.escape(child.button), true)
		equal(child.root.api.isOpen(), false)
		equal(p.isOpen(), true)
		equal(p.escape(p.box), true)
		equal(p.isOpen(), false)
	})
}
