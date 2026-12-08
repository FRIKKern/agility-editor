/** @typedef {{el: Element, onEscape?: (event: KeyboardEvent) => void}} Layer */

/** @param {Element} panel */
export function delegateBarkEscape(panel) {
	const layers = /** @type {{stack: Layer[]} | undefined} */ (globalThis[Symbol.for('ui-sdk.layers@2')])
	const layer = layers?.stack.findLast(({ el }) => el === panel)
	// The pinned BarkUI layer cancels Escape before emitting openchange. The palette handles its own Escape.
	if (layer) layer.onEscape = undefined
}

/** @param {HTMLElement} root @param {string | null} selector @param {Node} [inherited] */
function resolveBarkPortal(root, selector, inherited) {
	const doc = root.ownerDocument
	if (!selector && inherited) return inherited
	if (selector) {
		try {
			let scope = /** @type {Document | ShadowRoot} */ (root.getRootNode())
			while (scope) {
				const target = scope.querySelector(selector)
				if (target) return target
				scope = 'host' in scope ? /** @type {Document | ShadowRoot} */ (scope.host.getRootNode()) : null
			}
		} catch (error) {
			if (error.name === 'SyntaxError') return undefined
			throw error
		}
	}
	return typeof doc.defaultView?.HTMLElement.prototype.showPopover === 'function' ? root : doc.body
}

/** @param {HTMLElement} root @param {HTMLElement} panel @param {HTMLElement} backdrop */
export function barkDialogPlacement(root, panel, backdrop) {
	const hasPlaceholder = (part) => [...root.childNodes].some((node) =>
		node.nodeType === node.COMMENT_NODE && node.nodeValue === `ui-dialog ${part}`)
	const ownsPlacement = (node, target, part) => node.parentNode === target && hasPlaceholder(part) === (target !== root)
	const hasSheet = () => panel.getAttribute('data-presentation') === 'sheet'
	const selector = () => root.getAttribute('container')
	const contentSelector = () => panel.getAttribute('container') ?? selector()
	/** @type {{content: Node, backdrop: Node} | undefined} */ let placed
	/** @type {HTMLElement} */ let viewport

	function recordOpen() {
		// BarkUI has just moved its parts, including into any portal inherited from an ancestor popup.
		const content = hasSheet() ? panel.parentElement?.parentNode : panel.parentNode
		if (panel.isConnected && content && backdrop.isConnected) placed = { content, backdrop: backdrop.parentNode }
	}

	function owns(open, enhanced) {
		const inline = ownsPlacement(panel, root, 'content') && ownsPlacement(backdrop, root, 'backdrop')
		if (inline && (!enhanced || !open)) return true
		if (!enhanced || !panel.isConnected) return false
		const container = resolveBarkPortal(root, contentSelector(), placed?.content)
		const backdropContainer = resolveBarkPortal(root, selector(), placed?.backdrop)
		if (!container || !ownsPlacement(backdrop, backdropContainer, 'backdrop')) return false
		if (placed && (container !== placed.content || backdropContainer !== placed.backdrop)) return false
		if (!hasSheet()) return ownsPlacement(panel, container, 'content')
		const parent = panel.parentElement
		if (parent?.parentNode !== container || !hasPlaceholder('content') ||
			!parent.matches('ui-dialog-viewport[data-slot="dialog-viewport"]')) return false
		viewport ??= parent
		return parent === viewport
	}

	return { owns, recordOpen, reset: () => { placed = undefined },
		canOpen: () => !!resolveBarkPortal(root, selector()) && !!resolveBarkPortal(root, contentSelector()) }
}
