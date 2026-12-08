import { deepEqual, equal, ok } from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createCommandPalette } from '../src/chrome/command-palette.js'

export class StubElement extends EventTarget {
	capture = new EventTarget()
	attributes = new Map()
	/** @type {StubElement[]} */ children = []
	/** @type {StubElement|null} */ parentNode = null
	dataset = {}; title; ariaDescription; ariaDisabled; ariaExpanded; ariaKeyShortcuts
	id = ''; value = ''; text = ''
	/** @type {{isOpen(): boolean, setOpen(open: boolean, reason?: string): void}} */ api
	constructor(doc, tag) { super(); this.doc = doc; this.tag = tag; }
	addEventListener(type, listener, options) {
		super.addEventListener.call(options === true ? this.capture : this, type, listener, options)
	}
	setAttribute(name, value) { this.attributes.set(name, value); }
	attr(name) { return this.attributes.get(name) ?? null; }
	hasAttribute(name) { return this.attributes.has(name); }
	removeAttribute(name) { this.attributes.delete(name); }
	toggleAttribute(name, value) { value ? this.attributes.set(name, '') : this.attributes.delete(name); }
	get childNodes() { return this.children; }
	get hidden() { return this.hasAttribute('hidden'); }
	set hidden(hidden) { this.toggleAttribute('hidden', hidden); }
	get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
	set textContent(text) { this.text = text; }
	get isConnected() { return this.tag === '#document' || !!this.parentNode?.isConnected; }
	remove() {
		const siblings = this.parentNode?.children
		siblings?.splice(siblings.indexOf(this), 1); this.parentNode = null
	}
	append(node) { node.remove(); node.parentNode = this; this.children.push(node); }
	prepend(node) { this.append(node); this.children.unshift(this.children.pop()); }
	closest(tag) { return this.tag === tag ? this : this.parentNode?.closest(tag); }
	contains(node) { return this === node || !!node && this.contains(node.parentNode); }
	focus() { this.doc.activeElement = this; }
	querySelector(tag) {
		for (const child of this.children) {
			const match = child.tag === tag ? child : child.querySelector(tag)
			if (match) return match
		}
	}
}

export async function createBarkPaletteFixture() {
	const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom')
	const errors = []
	const virtualConsole = new VirtualConsole().on('jsdomError', (error) => errors.push(error))
	const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true, virtualConsole })
	const { document } = window
	const setGlobal = (key, value) => {
		Object.defineProperty(globalThis, key, { value, configurable: true })
	}
	const htmlElements = Object.getOwnPropertyNames(window).filter((key) => /^HTML.*Element$/.test(key))
	for (const key of ['window', 'document', 'customElements', 'navigator', 'Node', 'Element', 'HTMLElement',
		...htmlElements, 'ShadowRoot', 'MutationObserver', 'NodeFilter',
		'Event', 'CustomEvent', 'AbortController', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
		setGlobal(key, window[key])
	}
	setGlobal('CSS', { escape: (value) => value, supports: () => false })
	// JSDOM lacks constructable stylesheet support used by BarkUI inside shadow roots.
	window.CSSStyleSheet.prototype.replaceSync = () => {}
	Object.defineProperty(window.ShadowRoot.prototype, 'adoptedStyleSheets', { value: [], writable: true })
	window.Element.prototype.getAnimations = () => []
	window.matchMedia = (query) => ({
		matches: query === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {},
	})
	setGlobal('ResizeObserver', class { observe() {} disconnect() {} })
	const close = () => {
		window.close()
		deepEqual(errors, [])
	}

	const bark = new URL('../node_modules/@barkpark/barkui/', import.meta.url)
	const requirePart = createRequire(new URL('package.json', bark))
	for (const part of ['dialog', 'command', 'button', 'text-field']) {
		const { imports } = JSON.parse(readFileSync(new URL(`parts/${part}/part.json`, bark), 'utf8'))
		for (const specifier of imports) await import(pathToFileURL(requirePart.resolve(specifier)).href)
	}

	/** @param {(root: HTMLElement, panel: HTMLElement) => void} [configure] */
	async function mount(t, presentation = 'portal', configure) {
		const calls = []
		const palette = createCommandPalette(document, { onRunCommand: (command) => calls.push(command) })
		const { root } = palette
		const panel = /** @type {HTMLElement} */ (root.querySelector('ui-dialog-content'))
		const backdrop = root.querySelector('ui-dialog-backdrop')
		if (presentation === 'inline') {
			root.id = 'inline-palette'
			root.setAttribute('container', '#inline-palette')
		}
		if (presentation === 'sheet') root.setAttribute('presentation', 'sheet')
		configure?.(root, panel)
		const box = panel.querySelector('input')
		const list = panel.querySelector('ui-command-list')
		const row = /** @type {HTMLElement} */ (list.querySelector('[value="switch-surface:email"]'))
		const kbd = row.querySelector('kbd')
		const trigger = /** @type {HTMLElement} */ (root.querySelector('ui-button').firstElementChild)
		const dismiss = /** @type {HTMLElement} */ (panel.querySelector('ui-button').firstElementChild)
		document.body.append(root)
		t.after(() => {
			root.remove()
			backdrop.remove()
			panel.remove()
		})
		await Promise.resolve()
		ok(root.api)
		const isOpen = () => root.api.isOpen()
		const open = () => {
			trigger.click()
			equal(isOpen(), true)
			if (configure) return
			if (presentation === 'sheet') {
				equal(panel.parentElement.localName, 'ui-dialog-viewport')
				equal(panel.parentElement.parentNode, document.body)
			} else {
				equal(panel.parentNode, presentation === 'inline' ? root : document.body)
			}
		}
		const key = (key, target = box) => {
			const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true })
			target.dispatchEvent(event)
			return event.defaultPrevented
		}
		return { root, panel, backdrop, box, list, row, kbd, trigger, dismiss, calls, isOpen, open, key,
			escape: (target) => key('Escape', target) }
	}
	function overlay(t, id) {
		const node = document.createElement('div')
		node.id = id
		document.body.append(node)
		t.after(() => node.remove())
		return node
	}
	return { document, window, mount, close, overlay }
}

export function openPalette(palette, entry) {
	if (entry === 'API') palette.root.api.setOpen(true)
	else palette.trigger.click()
	equal(palette.isOpen(), true)
}
