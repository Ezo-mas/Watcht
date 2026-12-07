import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { WatchlistItem } from '#lib/api/types.js';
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
});
