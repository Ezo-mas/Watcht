import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import StarRating from './components/StarRating.svelte';
import { ratingSpoken, ratingWord, ratingWords } from './rating-scale';
import { starAt, starKey, starPress, starReleaseInside, starValueNow } from './star-rating';

const unrated = { value: null, preview: null };

describe('star rating keys', () => {
	it('moves a preview with the arrows from the saved score, and only saves on Enter or Space', () => {
		expect(starKey('ArrowRight', { value: 8, preview: null })).toEqual({
			type: 'preview',
			value: 9
		});
		expect(starKey('ArrowLeft', { value: 8, preview: null })).toEqual({
			type: 'preview',
			value: 7
		});
		// Up and Down follow the slider pattern too.
		expect(starKey('ArrowUp', { value: 8, preview: 9 })).toEqual({ type: 'preview', value: 10 });
		expect(starKey('ArrowDown', { value: 8, preview: 9 })).toEqual({ type: 'preview', value: 8 });
		expect(starKey('Enter', { value: 8, preview: 9 })).toEqual({ type: 'commit', value: 9 });
		expect(starKey(' ', { value: 8, preview: 6 })).toEqual({ type: 'commit', value: 6 });
	});

	it('starts an unrated title at 1 and stays within 1 to 10', () => {
		expect(starKey('ArrowRight', unrated)).toEqual({ type: 'preview', value: 1 });
		expect(starKey('ArrowLeft', unrated)).toEqual({ type: 'preview', value: 1 });
		expect(starKey('ArrowRight', { value: 10, preview: null })).toEqual({
			type: 'preview',
			value: 10
		});
		expect(starKey('PageUp', { value: 9, preview: null })).toEqual({ type: 'preview', value: 10 });
		expect(starKey('PageDown', { value: 2, preview: null })).toEqual({
			type: 'preview',
			value: 1
		});
		expect(starKey('Home', { value: 6, preview: null })).toEqual({ type: 'preview', value: 1 });
		expect(starKey('End', unrated)).toEqual({ type: 'preview', value: 10 });
	});

	it('jumps to a score with 1 to 9, and 0 for 10, but not with a modifier', () => {
		expect(starKey('7', unrated)).toEqual({ type: 'preview', value: 7 });
		expect(starKey('0', unrated)).toEqual({ type: 'preview', value: 10 });
		expect(starKey('7', unrated, { ctrl: true })).toBeNull();
		expect(starKey('7', unrated, { meta: true })).toBeNull();
		expect(starKey('a', unrated)).toBeNull();
	});

	it("doesn't save with nothing picked", () => {
		expect(starKey('Enter', unrated)).toBeNull();
		expect(starKey('Enter', { value: 8, preview: null })).toBeNull();
	});

	it('asks to remove only a saved score, and only where removal is offered', () => {
		expect(starKey('Delete', { value: 8, preview: null })).toEqual({ type: 'remove' });
		expect(starKey('Backspace', { value: 8, preview: 3 })).toEqual({ type: 'remove' });
		expect(starKey('Delete', unrated)).toBeNull();
		expect(starKey('Delete', { value: 8, preview: null }, {}, false)).toBeNull();
	});

	it('lets Escape drop an unsaved pick first, and through otherwise', () => {
		expect(starKey('Escape', { value: 8, preview: 5 })).toEqual({ type: 'cancel' });
		expect(starKey('Escape', { value: 8, preview: 8 })).toBeNull();
		expect(starKey('Escape', { value: 8, preview: null })).toBeNull();
	});
});

describe('star rating pointer', () => {
	const box = { left: 100, width: 200 };

	it('maps the pointer to the star under it, ten equal cells', () => {
		expect(starAt(100, box)).toBe(1);
		expect(starAt(110, box)).toBe(1);
		expect(starAt(121, box)).toBe(2);
		// The left edge of the seventh star is already 7.
		expect(starAt(221, box)).toBe(7);
		expect(starAt(299, box)).toBe(10);
	});

	it('clamps outside the stars (a drag past either end)', () => {
		expect(starAt(40, box)).toBe(1);
		expect(starAt(380, box)).toBe(10);
		expect(starAt(150, { left: 0, width: 0 })).toBe(1);
	});
});

describe('the rating scale', () => {
	it('has a word for every score', () => {
		expect(ratingWords).toHaveLength(10);
		expect(ratingWord(1)).toBe('Awful');
		expect(ratingWord(5)).toBe('Meh');
		expect(ratingWord(8)).toBe('Great');
		expect(ratingWord(10)).toBe('Masterpiece');
		expect(ratingWord(0)).toBe('');
		expect(ratingWord(7.5)).toBe('');
		expect(ratingSpoken(8)).toBe('8 out of 10, Great');
	});
});

/** The opening tag of the slider. */
function slider(html: string): string {
	return html.match(/<div[^>]*role="slider"[^>]*>/)?.[0] ?? '';
}
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('StarRating', () => {
	const base = { label: 'Your rating for The Matrix', oncommit: () => {} };

	it('is one focusable slider from 1 to 10 that says the saved score and its word', () => {
		const { body } = render(StarRating, { props: { ...base, value: 8 } });
		const tag = slider(body);
		expect(tag).toContain('aria-label="Your rating for The Matrix"');
		expect(tag).toContain('tabindex="0"');
		expect(tag).toContain('aria-valuemin="1"');
		expect(tag).toContain('aria-valuemax="10"');
		expect(tag).toContain('aria-valuenow="8"');
		expect(tag).toContain('aria-valuetext="8 out of 10, Great"');
		// Ten stars, eight filled; no separate buttons per score.
		expect(count(body, '<svg')).toBe(10);
		expect(count(body, 'fill-on-screen-rated text-on-screen-rated')).toBe(8);
		expect(body).not.toContain('<button');
		// How to use it, including removal when offered.
		const how = tag.match(/aria-describedby="([^"]*)"/)?.[1].split(' ')[0];
		expect(body).toContain(`id="${how}"`);
		expect(body).toMatch(/Arrow keys or 1 to 9 and 0 pick a score, Enter saves it\./);
	});

	it('says "Not rated" with no value, and mentions Delete only with a saved score', () => {
		const none = render(StarRating, { props: { ...base, value: null, onremove: () => {} } }).body;
		expect(slider(none)).toContain('aria-valuetext="Not rated"');
		// ARIA 1.2 requires a value within 1–10: the minimum, read out as "Not rated".
		expect(slider(none)).toContain('aria-valuenow="1"');
		expect(count(none, 'fill-none')).toBe(10);
		const rated = render(StarRating, { props: { ...base, value: 6, onremove: () => {} } }).body;
		expect(rated).toContain('Delete removes it');
	});

	it('previews a pick that is not saved yet, keeping the saved stars faint', () => {
		const { body } = render(StarRating, { props: { ...base, value: 8, preview: 5 } });
		expect(slider(body)).toContain('aria-valuenow="5"');
		expect(slider(body)).toContain('aria-valuetext="5 out of 10, Meh, not saved yet"');
		expect(count(body, 'fill-on-screen-rated text-on-screen-rated')).toBe(5);
		// Stars 6 to 8 are the saved score, shown faint.
		expect(count(body, 'fill-on-screen-rated/30')).toBe(3);
		expect(body).toContain('scale-115');
	});

	it('uses the page colours in a menu', () => {
		const { body } = render(StarRating, {
			props: { ...base, value: 3, tone: 'surface', size: 'menu' }
		});
		expect(count(body, 'fill-rated text-rated')).toBe(3);
		expect(count(body, 'text-line-strong')).toBe(7);
	});

	it('is out of the tab order while the rating loads, and busy while saving', () => {
		const off = slider(
			render(StarRating, { props: { ...base, value: null, disabled: true } }).body
		);
		expect(off).toContain('tabindex="-1"');
		expect(off).toContain('aria-disabled="true"');
		const busy = slider(render(StarRating, { props: { ...base, value: 4, busy: true } }).body);
		expect(busy).toContain('aria-busy="true"');
		expect(busy).toContain('tabindex="0"');
	});
});

describe('star rating pointer rules', () => {
	it('saves a touch or pen tap at once', () => {
		expect(starPress('touch', false)).toBe('commit');
		expect(starPress('pen', false)).toBe('commit');
	});

	it('saves a mouse click only after the pointer moved over the stars', () => {
		expect(starPress('mouse', true)).toBe('commit');
		// A screen reader's synthesized click, at the centre without moving there: a preview.
		expect(starPress('mouse', false)).toBe('preview');
		expect(starPress('', false)).toBe('preview');
		expect(starPress('', true)).toBe('commit');
	});

	it('drops a release above or below the stars, and clamps one beside them', () => {
		const box = { top: 100, height: 40 };
		expect(starReleaseInside(100, box)).toBe(true);
		expect(starReleaseInside(140, box)).toBe(true);
		expect(starReleaseInside(99, box)).toBe(false);
		expect(starReleaseInside(141, box)).toBe(false);
		// Left and right of the line are inside vertically; starAt clamps them to 1 and 10.
		expect(starAt(-50, { left: 0, width: 200 })).toBe(1);
		expect(starAt(500, { left: 0, width: 200 })).toBe(10);
	});

	it('always gives the slider a value within 1–10', () => {
		expect(starValueNow(0)).toBe(1);
		expect(starValueNow(7)).toBe(7);
		expect(starValueNow(10)).toBe(10);
	});
});
