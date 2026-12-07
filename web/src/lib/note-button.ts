// A watchlist card's note button along the bottom of its poster
// (DESIGN.md, Watchlist): what it says and whether it's usable, kept here
// so it can be tested without a DOM.

export interface NoteButton {
	/** add: no note yet (shown on hover and focus, always on touch); read: there's a note (always shown). */
	mode: 'add' | 'read';
	/** The visible label. */
	label: string;
	/** Its accessible name (starts with the visible label). */
	name: string;
	/** Off while the watchlist is being reordered, so it can't get in a drag's way. */
	disabled: boolean;
}

export function noteButton(item: { title: string; notes: string }, reordering = false): NoteButton {
	const read = item.notes.trim() !== '';
	return {
		mode: read ? 'read' : 'add',
		label: read ? 'Read note' : 'Add note',
		name: read ? `Read note on ${item.title}` : `Add note to ${item.title}`,
		disabled: reordering
	};
}
