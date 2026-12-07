import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { WatchlistItem } from '../api/types';
import ListChooser from './ListChooser.svelte';
import StripWatchlist from './StripWatchlist.svelte';
import WatchlistButton from './WatchlistButton.svelte';
import WatchlistNote from './WatchlistNote.svelte';
import WhenMenu from './WhenMenu.svelte';

const fake = vi.hoisted(() => ({
	entry: { item: null as unknown, ready: true, busy: false, error: '', stamp: 1 },
	load: vi.fn()
}));

vi.mock('../watchlist.svelte', () => ({
	useWatchlist: () => ({
		entry: () => fake.entry,
		load: fake.load,
		save: vi.fn(),
		remove: vi.fn(),
		generation: 1
	})
}));

const target = { kind: 'movie' as const, tmdbId: 603, title: 'The Matrix' };
const saved: WatchlistItem = {
	id: 7,
	kind: 'movie',
	tmdb_id: 603,
	title: 'The Matrix',
	poster_path: '',
	poster_url: '',
	release_date: '1999-03-30',
	vote_average: 8.2,
	notes: '',
	rank: 0,
	added_at: '2026-12-06T12:00:00Z'
};
/** The bar's own square buttons (stripSquare), not the rows inside their menus. */
function barButtons(html: string): string[] {
	return [...html.matchAll(/<button[^>]*>/g)]
		.map((m) => m[0])
		.filter((tag) => tag.includes('w-10 sm:w-8'))
		.map((tag) => tag.match(/aria-label="([^"]*)"/)?.[1] ?? '');
}
const barButton = (html: string, label: string) =>
	[...html.matchAll(/<button[^>]*>/g)]
		.map((m) => m[0])
		.find((tag) => tag.includes('w-10 sm:w-8') && tag.includes(`aria-label="${label}"`)) ?? '';
/** The text of the tooltip with this id, tags stripped. */
function tooltip(html: string): string {
	const tip = html.match(/<div[^>]*role="tooltip"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
	return tip
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

describe('card bar watchlist actions', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		fake.entry = { item: null, ready: true, busy: false, error: '', stamp: 1 };
	});

	it('shows the list button, then the bookmark, while the title is not saved', () => {
		const html = render(StripWatchlist, { props: { target } }).body;
		expect(barButtons(html)).toEqual(['Add The Matrix to a list', 'Add The Matrix to watchlist']);
	});

	it('hides the bookmark once the title is saved and turns the list button blue', () => {
		fake.entry = { item: saved, ready: true, busy: false, error: '', stamp: 2 };
		const html = render(StripWatchlist, { props: { target } }).body;
		expect(barButtons(html)).toEqual(['Add The Matrix to a list']);
		expect(html).not.toContain('The Matrix is on your watchlist');
		expect(barButton(html, 'Add The Matrix to a list')).toContain('bg-listed');
	});

	it('keeps the bookmark while membership is still loading or failed, so nothing is claimed', () => {
		fake.entry = { item: null, ready: false, busy: false, error: '', stamp: 0 };
		expect(barButtons(render(StripWatchlist, { props: { target } }).body)).toContain(
			'Loading watchlist for The Matrix'
		);
		fake.entry = { item: null, ready: false, busy: false, error: 'Try later.', stamp: 0 };
		expect(barButtons(render(StripWatchlist, { props: { target } }).body)).toContain(
			'Retry loading watchlist for The Matrix'
		);
	});

	it('uses the cards’ tooltip instead of a native title on bar buttons', () => {
		const html = render(StripWatchlist, { props: { target } }).body;
		const bookmark = barButton(html, 'Add The Matrix to watchlist');
		expect(bookmark).toContain('aria-label');
		expect(bookmark).not.toContain('title=');
		expect(html).toContain('role="tooltip"');
		expect(html).toMatch(
			/role="tooltip" aria-hidden="true"[^>]*>(?:<!--[^>]*-->)*Add to watchlist</
		);
	});
});

describe('list button info', () => {
	beforeEach(() => {
		fake.entry = { item: null, ready: true, busy: false, error: '', stamp: 1 };
	});

	it('says which lists the title is on, as the button’s description', () => {
		fake.entry = { item: saved, ready: true, busy: false, error: '', stamp: 2 };
		const html = render(ListChooser, { props: { ...target, compact: true } }).body;
		const button = html.match(/<button[^>]*aria-label="Add The Matrix to a list"[^>]*>/)?.[0] ?? '';
		const describedBy = button.match(/aria-describedby="([^"]+)"/)?.[1];
		expect(describedBy).toBeTruthy();
		expect(html).toContain(`id="${describedBy}" popover="manual" role="tooltip"`);
		expect(tooltip(html)).toBe('On 1 list : Watchlist');
	});

	it('says when the title is on no list, or that lists are still being checked', () => {
		expect(tooltip(render(ListChooser, { props: { ...target, compact: true } }).body)).toBe(
			'Not on any list'
		);
		fake.entry = { item: null, ready: false, busy: false, error: '', stamp: 0 };
		expect(tooltip(render(ListChooser, { props: { ...target, compact: true } }).body)).toBe(
			'Checking your lists…'
		);
	});

	it('keeps the full-size title-page button without the card info', () => {
		const html = render(ListChooser, { props: target }).body;
		expect(html).not.toContain('role="tooltip"');
		expect(html).toContain('Add to list');
	});
});

describe('watchlist card note button', () => {
	/** The note button along the poster's bottom. */
	const noteButtonTag = (html: string) =>
		html.match(/<button[^>]*data-note-button[^>]*>/)?.[0] ?? '';

	it('offers "Add note" when there is none, shown on hover, focus, or touch', () => {
		const html = render(WatchlistNote, { props: { item: saved } }).body;
		const tag = noteButtonTag(html);
		expect(tag).toContain('data-note-button="add"');
		expect(tag).toContain('aria-label="Add note to The Matrix"');
		expect(tag).toContain('aria-haspopup="dialog"');
		expect(tag).toContain('group-hover/card:opacity-100');
		expect(tag).toContain('[@media(hover:none)]:opacity-100');
		expect(tag).not.toMatch(/\sdisabled(=""|\s|>)/);
		expect(html).toMatch(/>Add note<\/span>/);
		expect(html).not.toContain('data-note-reveal');
	});

	it('offers "Read note" with the note as its description, ready to slide up', () => {
		const html = render(WatchlistNote, {
			props: { item: { ...saved, notes: 'IMAX, with Sam' } }
		}).body;
		const tag = noteButtonTag(html);
		expect(tag).toContain('data-note-button="read"');
		expect(tag).toContain('aria-label="Read note on The Matrix"');
		const described = tag.match(/aria-describedby="([^"]+)"/)?.[1];
		expect(html).toMatch(new RegExp(`id="${described}" hidden(="")?>IMAX, with Sam<`));
		// Always shown (state you should see), not only on hover.
		expect(tag).not.toContain('opacity-0');
		expect(html).toMatch(/>Read note<\/span>/);
		// The note waits below the poster's edge until the button is hovered, focused, or tapped.
		expect(html).toMatch(/data-note-reveal[^>]*class="[^"]*translate-y-full/);
		expect(html).toContain('IMAX, with Sam');
	});

	it('is off while the watchlist is being reordered, so it stays out of a drag', () => {
		const read = noteButtonTag(
			render(WatchlistNote, { props: { item: { ...saved, notes: 'IMAX' }, reordering: true } }).body
		);
		expect(read).toMatch(/\sdisabled(=""|\s|>)/);
		const add = noteButtonTag(
			render(WatchlistNote, { props: { item: saved, reordering: true } }).body
		);
		expect(add).toMatch(/\sdisabled(=""|\s|>)/);
		expect(add).toContain('invisible');
	});

	it('edits the note in its own popover, without a position field', () => {
		const html = render(WatchlistNote, { props: { item: { ...saved, notes: 'IMAX' } } }).body;
		expect(html).toContain('<textarea');
		expect(html).toContain('Save note');
		expect(html).not.toContain('Position');
		expect(html).not.toContain('inputmode="numeric"');
	});
});

describe('title page watchlist button', () => {
	it('reads as on your watchlist and offers confirmed removal when saved', () => {
		fake.entry = { item: saved, ready: true, busy: false, error: '', stamp: 2 };
		const html = render(WatchlistButton, { props: { ...target, allowRemove: true } }).body;
		expect(html).toMatch(/>\s*On your watchlist\s*</);
		expect(html).toContain('Remove from watchlist…');
		expect(html).toContain('popovertarget=');
		expect(html).toContain('Remove <strong');
	});

	it('adds when the title is not saved', () => {
		fake.entry = { item: null, ready: true, busy: false, error: '', stamp: 1 };
		const html = render(WatchlistButton, { props: { ...target, allowRemove: true } }).body;
		const button = html.match(/<button[^>]*>/)?.[0] ?? '';
		expect(button).toContain('aria-label="Add The Matrix to watchlist"');
		expect(button).not.toContain('popovertarget');
		expect(html).toMatch(/>\s*Add to watchlist\s*</);
	});
});

describe('card check tooltip', () => {
	const release = { label: 'Release date', detail: '30 Mar 1999', enabled: true };
	it('replaces the native title on a usable card check', () => {
		const html = render(WhenMenu, {
			props: {
				label: 'Mark The Matrix watched',
				title: 'Mark as watched',
				onmark: () => {},
				release,
				popup: true,
				trigger: (() => {}) as never
			}
		}).body;
		expect(html.match(/<button[^>]*aria-label="Mark The Matrix watched"[^>]*>/)?.[0]).not.toContain(
			'title='
		);
		expect(tooltip(html)).toBe('Mark as watched');
	});
});
