// What the star line (StarRating) does with a key or a pointer, kept apart
// from the component so it can be tested without a browser.

/** The slider's state: the saved score and the one being picked, each null when none. */
export interface StarState {
	value: number | null;
	preview: number | null;
}

/**
 * What a key does:
 * - preview: show this score, not saved yet;
 * - commit: save this score;
 * - remove: ask to remove the saved score;
 * - cancel: drop the unsaved pick (the key mustn't also close a menu);
 * - null: not ours, let it through.
 */
export type StarAction =
	| { type: 'preview'; value: number }
	| { type: 'commit'; value: number }
	| { type: 'remove' }
	| { type: 'cancel' }
	| null;

const clamp = (n: number) => Math.min(10, Math.max(1, n));

/**
 * The slider pattern, with saving held back until Enter or Space: arrows
 * move by one (from the pick, else the saved score, else nothing, so the
 * first right arrow is 1), Page Up and Down by three, Home and End to the
 * ends, 1–9 and 0 (10) straight to a score.
 */
export function starKey(
	key: string,
	state: StarState,
	modifiers: { alt?: boolean; ctrl?: boolean; meta?: boolean } = {},
	canRemove = true
): StarAction {
	const from = state.preview ?? state.value ?? 0;
	switch (key) {
		case 'ArrowRight':
		case 'ArrowUp':
			return { type: 'preview', value: clamp(from + 1) };
		case 'ArrowLeft':
		case 'ArrowDown':
			return { type: 'preview', value: clamp(from - 1) };
		case 'PageUp':
			return { type: 'preview', value: clamp(from + 3) };
		case 'PageDown':
			return { type: 'preview', value: clamp(from - 3) };
		case 'Home':
			return { type: 'preview', value: 1 };
		case 'End':
			return { type: 'preview', value: 10 };
		case 'Enter':
		case ' ':
			return state.preview !== null ? { type: 'commit', value: state.preview } : null;
		case 'Delete':
		case 'Backspace':
			return state.value !== null && canRemove ? { type: 'remove' } : null;
		case 'Escape':
			return state.preview !== null && state.preview !== state.value ? { type: 'cancel' } : null;
	}
	if (/^[0-9]$/.test(key) && !modifiers.alt && !modifiers.ctrl && !modifiers.meta) {
		return { type: 'preview', value: key === '0' ? 10 : Number(key) };
	}
	return null;
}

/**
 * The score under a pointer: the ten stars split the slider's width into
 * equal cells, so the left edge of the seventh star is already 7.
 */
export function starAt(clientX: number, box: { left: number; width: number }): number {
	if (box.width <= 0) return 1;
	return clamp(Math.ceil(((clientX - box.left) / box.width) * 10));
}
