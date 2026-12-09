import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { Rating, RatingEntry } from '#lib/api/types.js';
import RatingCard from './RatingCard.svelte';

const fake = vi.hoisted(() => ({
	rating: { value: 8, rated_at: '2026-12-01T10:00:00Z' } as Rating | null | undefined
}));

vi.mock('../../../lib/ratings.svelte', () => ({
	useRatings: () => ({
		entry: () => ({ rating: fake.rating, busy: false, loadError: '', stamp: 1, reading: 0 }),
		load: vi.fn(),
		save: vi.fn(),
		seed: vi.fn(),
		generation: 1
	})
}));
vi.mock('../../../lib/watchlist.svelte', () => ({
	useWatchlist: () => ({
		entry: () => ({ item: null, ready: true, busy: false, error: '', stamp: 1 }),
		load: vi.fn(),
		save: vi.fn(),
		remove: vi.fn(),
		movieMarked: vi.fn(),
		generation: 1
	}),
	watchlistRevision: () => 0
}));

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
const episode: RatingEntry = {
	kind: 'episode',
	tmdb_id: 62085,
	title: 'Cat’s in the Bag...',
	poster_url: '',
	value: 9,
	rated_at: '2026-12-02T10:00:00Z',
	tmdb_vote_average: 0,
	release_date: '2008-01-27',
	show_tmdb_id: 1396,
	show_title: 'Breaking Bad',
	season_number: 1,
	episode_number: 2,
	episode_linkable: true
};

const labels = (html: string) =>
	[...html.matchAll(/<button[^>]*aria-label="([^"]*)"[^>]*>/g)].map((m) => m[1]);
/** The long-press actions dialog's contents. */
const dialog = (html: string) => html.slice(html.lastIndexOf('<dialog'));

describe('a Ratings page card (the shared TitleCard)', () => {
	beforeEach(() => {
		fake.rating = { value: 8, rated_at: '2026-12-01T10:00:00Z' };
	});

	it('has the same actions as other cards: mark watched, the lists, and the rating badge', () => {
		const html = render(RatingCard, { props: { item: movie } }).body;
		const names = labels(html);
		expect(names).toContain('Mark The Matrix watched');
		expect(names).toContain('Add The Matrix to a list');
		expect(names).toContain('Add The Matrix to watchlist');
		expect(names).toContain(
			'TMDB score 8.3. Your rating: 8 out of 10, Great. Change your rating of The Matrix'
		);
		expect(html).toContain('id="mark-rated-movie-603"');
		// No ⋯ overflow on the card any more, and no star on the bar.
		expect(names.some((n) => n.startsWith('More actions') || n.startsWith('Card actions'))).toBe(
			false
		);
		expect(html).not.toContain('%</span>');
	});

	it('offers the same actions in its long-press dialog', () => {
		const actions = dialog(render(RatingCard, { props: { item: movie } }).body);
		expect(actions).toMatch(/>\s*(<!---->)?Mark as watched(<!---->)?\s*<\/button>/);
		expect(labels(actions)).toEqual(
			expect.arrayContaining(['Add The Matrix to watchlist', 'Add The Matrix to a list'])
		);
	});

	it('shows both scores in the badge and the date in the caption', () => {
		const html = render(RatingCard, { props: { item: movie } }).body;
		expect(html).toContain('Your rating: 8 out of 10, Great.');
		expect(html).toContain('<time datetime="2026-12-01T10:00:00Z"');
		expect(html).toMatch(/data-yours[^>]*>8<\/span>/);
		expect(html).toMatch(/data-community[^>]*>8\.3<\/span>/);
	});

	it("marks and rates an episode itself, with its show's watchlist buttons", () => {
		const html = render(RatingCard, { props: { item: episode } }).body;
		const names = labels(html);
		expect(names).toContain('Mark Breaking Bad · S01E02 · Cat’s in the Bag... watched');
		expect(names).toContain('Add Breaking Bad to a list');
		// No TMDB score: the badge has your slot only.
		expect(names).toContain(
			'Your rating: 8 out of 10, Great. Change your rating of Breaking Bad · S01E02 · Cat’s in the Bag...'
		);
		expect(html).not.toContain('data-community');
	});
});
