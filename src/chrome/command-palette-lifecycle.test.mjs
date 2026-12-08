import { deepEqual, equal } from 'node:assert/strict'
import { after, test } from 'node:test'
import { createBarkPaletteFixture } from '../../test-support/command-palette.mjs'
import { createChromeButton } from './button.js'

const { document, mount, close } = await createBarkPaletteFixture()
after(close)

const layers = globalThis[Symbol.for('ui-sdk.layers@2')]
const topLayer = () => layers.stack.findLast((layer) => layer.active() && layer.el.ownerDocument === document)

function overlay(t, id) {
	const node = document.createElement('div')
	node.id = id
	document.body.append(node)
	t.after(() => node.remove())
	return node
}

function openPalette(p, entry) {
	if (entry === 'API') p.root.api.setOpen(true)
	else p.trigger.click()
	equal(p.isOpen(), true)
}

for (const mode of ['portal', 'sheet']) {
	for (const entry of ['trigger', 'API']) {
		test(`${entry} open keeps ${mode} controls working after BarkUI moves both parts`, async (t) => {
			const first = overlay(t, 'overlay'), second = overlay(t, 'overlay-2')
			const p = await mount(t, mode, (root) => root.setAttribute('close-on-outside-press', 'false'))
			const content = () => mode === 'sheet' ? p.panel.parentElement : p.panel
			const openAndMove = async (afterMove) => {
				p.root.setAttribute('container', '#overlay')
				p.panel.removeAttribute('initial-focus')
				openPalette(p, entry)
				await Promise.resolve()
				const original = content()
				equal(original.parentNode, first)
				equal(p.backdrop.parentNode, first)
				p.root.setAttribute('container', '#overlay-2')
				p.panel.setAttribute('initial-focus', 'auto')
				equal(content(), original)
				equal(content().parentNode, second)
				equal(p.backdrop.parentNode, second)
				afterMove()
			}

			await openAndMove(() => equal(p.escape(p.box), true))
			equal(p.isOpen(), false)
			await openAndMove(() => p.dismiss.click())
			equal(p.isOpen(), false)
			await openAndMove(() => equal(p.key('Enter'), true))
			equal(p.isOpen(), false)
			deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email'])

			await openAndMove(() => {
				const replacement = second.cloneNode(false)
				second.replaceWith(replacement)
				t.after(() => replacement.remove())
				replacement.append(p.backdrop, content(), p.row)
				const seen = []
				for (const target of [p.row, replacement]) {
					target.addEventListener('keydown', (e) => seen.push([e.currentTarget, e.defaultPrevented]))
				}
				equal(p.escape(p.kbd), false)
				deepEqual(seen, [[p.row, false], [replacement, false]])
				p.list.append(p.row)
				equal(p.escape(p.box), false)
				equal(p.key('Enter'), false)
				p.dismiss.click()
				equal(p.isOpen(), true)
				equal(p.calls.length, 1)
			})
		})
	}

	for (const target of ['root', 'panel']) {
		test(`a malformed ${target} selector cancels ${mode} API open and the trigger can retry`, async (t) => {
			const container = overlay(t, 'recovery-overlay')
			const p = await mount(t, mode, () => {})
			p[target].setAttribute('container', '[')
			equal(p.root.api.setOpen(true), false)
			equal(p.isOpen(), false)
			equal(p.panel.hidden, true)
			equal(p.backdrop.hasAttribute('hidden'), true)
			equal(p.panel.parentNode, p.root)
			equal(p.backdrop.parentNode, p.root)
			equal(layers.stack.some(({ el }) => el === p.panel), false)
			equal(p.trigger.ariaExpanded, 'false')
			p[target].setAttribute('container', '#recovery-overlay')
			p.open()
			equal(container.contains(p.panel), true)
			equal(p.key('Enter'), true)
			equal(p.isOpen(), false)
			deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email'])
		})
	}
}

test('Escape yields to a non-modal child layer while the palette filter has focus', async (t) => {
	const p = await mount(t)
	p.open()
	const child = document.createElement('ui-dialog')
	child.setAttribute('modal', 'false')
	const trigger = document.createElement('ui-dialog-trigger')
	const slot = document.createElement('span')
	slot.textContent = 'Open child'
	trigger.append(slot)
	const panel = document.createElement('ui-dialog-content')
	child.append(trigger, panel)
	p.panel.append(child)
	await Promise.resolve()
	slot.click()
	equal(child.api.isOpen(), true)
	equal(topLayer()?.el, panel)
	p.box.focus()
	equal(document.activeElement, p.box)
	p.escape(p.box)
	equal(p.isOpen(), true)
	equal(child.api.isOpen(), true)
	panel.focus()
	equal(p.escape(panel), true)
	equal(child.api.isOpen(), false)
	equal(p.isOpen(), true)
	equal(topLayer()?.el, p.panel)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
})

for (const entry of ['trigger', 'API']) {
	test(`${entry} open owns a sheet viewport through successive container overrides in one turn`, async (t) => {
		const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), gamma = overlay(t, 'gamma')
		const p = await mount(t, 'sheet', (root) => root.setAttribute('container', '#alpha'))
		openPalette(p, entry)
		if (entry === 'trigger') await Promise.resolve()
		const viewport = p.panel.parentElement
		equal(viewport.parentNode, alpha)
		equal(p.backdrop.parentNode, alpha)
		p.panel.setAttribute('container', '#beta')
		equal(viewport.parentNode, beta)
		p.panel.setAttribute('container', '#gamma')
		equal(viewport.parentNode, gamma)
		equal(p.backdrop.parentNode, alpha)
		equal(p.escape(p.box), true)
		equal(p.isOpen(), false)

		openPalette(p, entry)
		p.panel.setAttribute('container', '')
		equal(viewport.parentNode, document.body)
		equal(p.backdrop.parentNode, alpha)
		equal(p.escape(p.box), true)
		equal(p.isOpen(), false)
	})

	test(`${entry} open keeps sheet ownership when removing an override restores an inherited portal`, async (t) => {
		const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
		const outer = document.createElement('ui-dialog')
		const content = document.createElement('ui-dialog-content')
		outer.setAttribute('container', '#alpha')
		outer.append(content)
		document.body.append(outer)
		t.after(() => outer.remove())
		const p = await mount(t, 'sheet', (_, panel) => panel.setAttribute('container', '#beta'))
		outer.api.setOpen(true)
		content.append(p.root)
		openPalette(p, entry)
		await Promise.resolve()
		const viewport = p.panel.parentElement
		equal(viewport.parentNode, beta)
		equal(p.backdrop.parentNode, alpha)
		p.panel.removeAttribute('container')
		equal(viewport.parentNode, alpha)
		equal(p.escape(p.box), true)
		equal(p.isOpen(), false)
		equal(outer.api.isOpen(), true)
	})

	test(`${entry} open rejects a displaced sheet viewport before its backdrop remounts`, async (t) => {
		const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta')
		const p = await mount(t, 'sheet', (root) => root.setAttribute('container', '#alpha'))
		openPalette(p, entry)
		await Promise.resolve()
		const viewport = p.panel.parentElement
		p.root.setAttribute('container', '#beta')
		equal(viewport.parentNode, alpha)
		equal(p.backdrop.parentNode, alpha)
		const replacement = beta.cloneNode(false)
		beta.replaceWith(replacement)
		t.after(() => replacement.remove())
		replacement.append(viewport)
		equal(p.key('Enter'), false)
		equal(p.escape(p.box), false)
		p.dismiss.click()
		equal(p.isOpen(), true)
		deepEqual(p.calls, [])
	})

	for (const mode of ['portal', 'sheet']) {
		test(`${entry} open Escape reaches the focused child below a remounted ${mode} palette`, async (t) => {
			const alpha = overlay(t, 'alpha'), beta = overlay(t, 'beta'), gamma = overlay(t, 'gamma')
			const p = await mount(t, mode, (root) => root.setAttribute('container', '#alpha'))
			openPalette(p, entry)
			const child = document.createElement('ui-dialog')
			const content = document.createElement('ui-dialog-content')
			const {host, slot: button, setDisabled} = createChromeButton(document, 'Child action', () => {})
			child.setAttribute('modal', 'false')
			child.setAttribute('container', '#gamma')
			setDisabled(false)
			content.append(host)
			child.append(content)
			p.panel.append(child)
			await Promise.resolve()
			child.api.setOpen(true)
			equal(topLayer()?.el, content)
			equal(content.parentNode, gamma)
			equal(p.backdrop.parentNode, alpha)
			p.root.setAttribute('container', '#beta')
			p.panel.setAttribute('initial-focus', 'auto')
			equal(p.backdrop.parentNode, beta)
			equal(topLayer()?.el, mode === 'portal' ? p.panel : content)

			button.focus()
			equal(document.activeElement, button)
			if (mode === 'portal') {
				const seen = []
				p.row.addEventListener('keydown', (event) => seen.push(event.defaultPrevented))
				p.panel.append(p.row)
				equal(p.escape(p.kbd), false)
				deepEqual(seen, [false])
				p.list.append(p.row)

				const above = document.createElement('ui-dialog')
				const aboveContent = document.createElement('ui-dialog-content')
				above.append(aboveContent)
				document.body.append(above)
				t.after(() => above.remove())
				await Promise.resolve()
				above.api.setOpen(true)
				equal(topLayer()?.el, aboveContent)
				equal(p.escape(button), true)
				equal(above.api.isOpen(), false)
				equal(child.api.isOpen(), true)
				button.focus()
			}
			equal(p.escape(button), true)
			equal(child.api.isOpen(), false)
			equal(p.isOpen(), true)
			equal(p.escape(p.box), true)
			equal(p.isOpen(), false)
		})
	}
}
