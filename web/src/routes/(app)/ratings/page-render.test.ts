import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { RatingEntry } from '#lib/api/types.js';
import { createRatingState } from '#lib/ratings.svelte.js';
import { parseRatingsView } from '#lib/ratings-view.js';
import Page from './+page.svelte';

// The page's own shared state, so the test can see what the page did to it.
const shared = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock('../../../lib/ratings.svelte', async (original) => {
	const actual = await original<typeof import('#lib/ratings.svelte.js')>();
	return { ...actual, useRatings: () => shared.state };
});

const movie: RatingEntry = {
	kind: 'movie',
	tmdb_id: 603,
	title: 'The Matrix',
	poster_url: '',
	value: 8,
	rated_at: '2026-12-01T10:00:00Z',
	tmdb_vote_average: 8.25,
	release_date: '1999-03-31'
};

describe('the Ratings page', () => {
	it("fills the shared state from its list while rendering, before the cards' stars would ask", () => {
		const state = createRatingState();
		state.setOwner(1);
		shared.state = state;
		const data = {
			ratings: { items: [movie], next_offset: null, total: 1 },
			ratingsRequestedAt: 0,
			view: parseRatingsView(new URLSearchParams())
		};
		// Effects never run on the server: only a seed made during rendering shows here.
		const body = render(Page, { props: { data } as never }).body;
		expect(state.entry('movie', 603).rating).toEqual({
			value: 8,
			rated_at: '2026-12-01T10:00:00Z'
		});
		expect(body).toContain('id="rated-movie-603"');
	});
});
