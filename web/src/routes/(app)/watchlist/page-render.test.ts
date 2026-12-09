import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { WatchlistItem } from '#lib/api/types.js';
import { formatDay } from '#lib/format.js';
import { createWatchlistState } from '#lib/watchlist.svelte.js';
import Page from './+page.svelte';

// The page's own shared state, so the test can see what the page did to it.
const shared = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock('../../../lib/watchlist.svelte', async (original) => {
	const actual = await original<typeof import('#lib/watchlist.svelte.js')>();
	return { ...actual, useWatchlist: () => shared.state };
});

const item = {
	id: 7,
	kind: 'movie',
	tmdb_id: 603,
	title: 'The Matrix',
	poster_url: '',
	vote_average: 8.2,
	release_date: '1999-03-31',
	notes: '',
	rank: 1
} as unknown as WatchlistItem;

describe('the Watchlist page', () => {
	it('shows the current sort and direction without adding a Watchlist search control', () => {
		const state = createWatchlistState();
		state.setOwner(1);
		shared.state = state;
		const data = {
			watchlist: { items: [], next_offset: null },
			watchlistRequestedAt: 0,
			view: { sort: 'title', order: 'desc' }
		};
		const body = render(Page, { props: { data } as never }).body;
		const sort = body.match(/<button[^>]*aria-label="Sort: Title"[^>]*>/)?.[0];
		expect(sort).toContain('popovertarget=');
		expect(body).toContain('aria-label="Z to A. Switch to a to z"');
		expect(body).not.toMatch(/\bSearch\b/);
	});

	it("fills the shared state from its list while rendering, before the cards' buttons would ask", () => {
		const state = createWatchlistState();
		state.setOwner(1);
		shared.state = state;
		const data = {
			watchlist: { items: [item], next_offset: null },
			watchlistRequestedAt: 0,
			view: { sort: 'rank', order: 'asc' }
		};
		// Effects never run on the server: only a seed made during rendering shows here.
		const body = render(Page, { props: { data } as never }).body;
		expect(state.entry('movie', 603)).toMatchObject({ ready: true, item: { id: 7 } });
		expect(body).toContain('id="listed-7"');
	});

	it('puts the note on the poster (Read note), not clamped under the caption, and has no ⋯', () => {
		const state = createWatchlistState();
		state.setOwner(1);
		shared.state = state;
		const data = {
			watchlist: { items: [{ ...item, notes: 'IMAX, with Sam' }], next_offset: null },
			watchlistRequestedAt: 0,
			view: { sort: 'rank', order: 'asc' }
		};
		const body = render(Page, { props: { data } as never }).body;
		expect(body).toContain('data-note-button="read"');
		expect(body).toContain('aria-label="Read note on The Matrix"');
		expect(body).not.toContain('line-clamp-2');
		expect(body).not.toContain('Your note: ');
		expect(body).not.toContain('aria-label="More actions for The Matrix"');
		expect(body).not.toContain('aria-label="Card actions for The Matrix"');
		// The date stays in the caption.
		expect(body).toContain(formatDay('1999-03-31'));
		// The rating badge is in the corner, and the reorder button starts in Reorder mode.
		expect(body).toContain('aria-label="TMDB score 8.2. Your rating of The Matrix"');
		expect(body).not.toMatch(/Done\s*<\/button>/);
	});
});
