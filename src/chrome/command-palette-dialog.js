/** @typedef {{el: Element, onEscape?: (event: KeyboardEvent) => void}} Layer */

/** @param {Element} panel */
export function delegateBarkEscape(panel) {
	const layers = /** @type {{stack: Layer[]} | undefined} */ (globalThis[Symbol.for('ui-sdk.layers@2')])
	const layer = layers?.stack.findLast(({ el }) => el === panel)
	// The pinned BarkUI layer cancels Escape before emitting openchange. The palette handles its own Escape.
	if (layer) layer.onEscape = undefined
}

/** @param {HTMLElement} root */
function* portalScopes(root) {
	for (let scope = /** @type {Document | ShadowRoot} */ (root.getRootNode()); scope;) {
		yield scope
		scope = 'host' in scope ? /** @type {Document | ShadowRoot} */ (scope.host.getRootNode()) : null
	}
}

/** @param {HTMLElement} root @param {string | null} selector */
function resolveBarkPortal(root, selector) {
	if (selector) for (const scope of portalScopes(root)) {
		const target = scope.querySelector(selector)
		if (target) return target
	}
	const doc = root.ownerDocument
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
	/** @type {{content: Node, backdrop: Node, viewport?: HTMLElement} | undefined} */ let placed
	/** @type {(() => void) | undefined} */ let finishOpen
	/** @type {HTMLElement} */ let fallbackViewport

	function canOpen() {
		try {
			root.matches(selector() || '*')
			panel.matches(contentSelector() || '*')
			return true
		} catch (error) {
			if (error.name === 'SyntaxError') return false
			throw error
		}
	}

	/** @param {() => boolean} isOpen */
	function trackOpen(isOpen) {
		finishOpen?.()
		const Observer = root.ownerDocument.defaultView?.MutationObserver
		if (!Observer) return
		const observer = new Observer((records) => finish(records))
		// BarkUI moves its parts after openchange returns, including into inherited portals.
		// Read the opening moves even if another script moves the same nodes before the next microtask.
		for (const scope of portalScopes(root)) observer.observe(scope, { childList: true, subtree: true })
		finishOpen = finish
		queueMicrotask(() => { if (finishOpen === finish) finish() })

		function finish(records = observer.takeRecords()) {
			observer.disconnect()
			finishOpen = undefined
			if (!isOpen()) return
			const openingMove = (node) => {
				const additions = records.filter(({ addedNodes }) => Array.from(addedNodes).includes(node))
				// A quick reopen can restore a part in place before portaling it again.
				return additions.find(({ target }) => target !== root) ?? additions[0]
			}
			const panelMove = openingMove(panel)
			const panelParent = panelMove?.target ?? placed?.viewport ?? placed?.content ?? root
			const backdropParent = openingMove(backdrop)?.target ?? placed?.backdrop ?? root
			const sheet = /** @type {HTMLElement} */ (hasSheet() && panelParent !== root ? panelParent : null)
			// The sheet viewport can itself be moved after BarkUI inserts the panel.
			const content = sheet
				? records.slice(panelMove ? records.indexOf(panelMove) : 0)
					.find(({ removedNodes }) => Array.from(removedNodes).includes(sheet))?.target ?? sheet.parentNode
				: panelParent
			placed = { content, backdrop: backdropParent, viewport: sheet }
		}
	}

	function owns(open, enhanced) {
		const inline = ownsPlacement(panel, root, 'content') && ownsPlacement(backdrop, root, 'backdrop')
		if (inline && !open) placed = undefined
		if (inline && (!enhanced || !open)) return true
		if (!enhanced || !panel.isConnected) return false
		if (open) finishOpen?.()
		if (!canOpen()) return false
		const container = placed ? placed.content : resolveBarkPortal(root, contentSelector())
		const backdropContainer = placed ? placed.backdrop : resolveBarkPortal(root, selector())
		if (!container || !ownsPlacement(backdrop, backdropContainer, 'backdrop')) return false
		if (!hasSheet()) return ownsPlacement(panel, container, 'content')
		const parent = panel.parentElement
		if (parent?.parentNode !== container || !hasPlaceholder('content') ||
			!parent.matches('ui-dialog-viewport[data-slot="dialog-viewport"]')) return false
		if (placed) return parent === placed.viewport
		fallbackViewport ??= parent
		return parent === fallbackViewport
	}

	return { owns, trackOpen, recordOpen: () => finishOpen?.(), canOpen }
}
