// Transcript 1.12 follows its end. On WebKit its column may even be laid out
// bottom-up. Anchor the panel in viewport coordinates, not just its CSS height.
// Match the end tolerance in Transcript/list/plain-list.tsx.
const endTolerance = 4;
const floors = new WeakMap<HTMLElement, () => void>();

// Shrinking at the end would clamp scrollTop before paint. Reserve only the
// visible part of this transcript, not a spacer between this panel and the next.
// New text fills the space and scrolling back consumes it.
function reserve(scroller: HTMLElement, column: HTMLElement, height: number) {
	floors.get(scroller)?.();
	const prior = column.style.minBlockSize;
	const clear = () => {
		if (floors.get(scroller) !== clear) return;
		floors.delete(scroller);
		scroller.removeEventListener("scroll", trim);
		observer.disconnect();
		column.style.minBlockSize = prior;
	};
	const observer = new ResizeObserver(() => {
		if (column.getBoundingClientRect().height > height + 1) clear();
	});
	function trim() {
		const top = column.getBoundingClientRect().top;
		const remaining = scroller.getBoundingClientRect().bottom - top;
		if (remaining >= height - 0.5) return;
		height = remaining;
		column.style.minBlockSize = `${height}px`;
		// Reducing a reversed column changes its top, too.
		const shift = column.getBoundingClientRect().top - top;
		if (Math.abs(shift) >= 0.5) scroller.scrollTop += shift;
	}
	floors.set(scroller, clear);
	column.style.minBlockSize = `${height}px`;
	return {
		clear,
		finish() {
			if (floors.get(scroller) !== clear) return;
			if (column.getBoundingClientRect().height > height + 1) return clear();
			scroller.addEventListener("scroll", trim, { passive: true });
			observer.observe(column);
		},
	};
}

export function anchorResize(body: HTMLElement) {
	const scroller = body.closest<HTMLElement>("[data-transcript-scroller]");
	const column = scroller?.querySelector<HTMLElement>(":scope > [data-selectable]");
	if (!scroller || !column?.contains(body) || scroller.hasAttribute("data-restoring")) return;
	const top = body.getBoundingClientRect().top;
	const distance = scroller.getBoundingClientRect().bottom - column.getBoundingClientRect().top;
	const end = column.getBoundingClientRect().height - distance;
	const room = reserve(scroller, column, distance);
	let pinned = end <= endTolerance;
	return {
		...room,
		restore() {
			const shift = body.getBoundingClientRect().top - top;
			if (Math.abs(shift) >= 0.5) scroller.scrollTop += shift;
			// Transcript pins the list again on pointerup unless it has seen a scroll
			// away from its end. In a forward column only the range grew: take a single
			// pixel step back. Report the change before a fast release (native scroll
			// events are deferred), then restore it within the same paint.
			if (!pinned || column.getBoundingClientRect().height <= distance + endTolerance) return;
			const position = scroller.scrollTop;
			if (position > 0) scroller.scrollTop = position - 1;
			else if (position === 0 && !scroller.hasAttribute("data-reversed")) {
				// A short answer just became scrollable, starting at the very top.
				scroller.scrollTop = 1;
				scroller.dispatchEvent(new Event("scroll"));
				scroller.scrollTop = 0;
			}
			scroller.dispatchEvent(new Event("scroll"));
			if (scroller.scrollTop !== position) scroller.scrollTop = position;
			pinned = false;
		},
	};
}
