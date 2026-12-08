import { deepEqual, equal } from 'node:assert/strict'
import { after, test } from 'node:test'
import { createBarkPaletteFixture } from '../../test-support/command-palette.mjs'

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

for (const mode of ['portal', 'sheet']) {
	for (const entry of ['trigger', 'API']) {
		test(`${entry} open keeps ${mode} controls working after BarkUI moves both parts`, async (t) => {
			const first = overlay(t, 'overlay'), second = overlay(t, 'overlay-2')
			const p = await mount(t, mode, (root) => root.setAttribute('close-on-outside-press', 'false'))
			const content = () => mode === 'sheet' ? p.panel.parentElement : p.panel
			const openAndMove = async (afterMove) => {
				p.root.setAttribute('container', '#overlay')
				p.panel.removeAttribute('initial-focus')
				if (entry === 'API') p.root.api.setOpen(true)
				else p.trigger.click()
				equal(p.isOpen(), true)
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
