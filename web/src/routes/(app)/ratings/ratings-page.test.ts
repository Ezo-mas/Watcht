import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import { render } from 'svelte/server';
import type { RatingEntry } from '#lib/api/types.js';
import { formatDate } from '#lib/format.js';
import { load } from './+page';
import RatingCard from './RatingCard.svelte';

/** A Tooltip with exactly this text, as the server renders it. */
const tooltip = (text: string) =>
	new RegExp(
		`role="tooltip"[^>]*>(?:<!--[^>]*-->)*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:<!--[^>]*-->)*</div>`
	);

const fake = vi.hoisted(() => ({
	entry: { rating: undefined as { value: number; rated_at: string } | null | undefined }
}));

vi.mock('../../../lib/ratings.svelte', () => ({
	useRatings: () => ({
		entry: () => ({ ...fake.entry, busy: false, loadError: '', stamp: 1 }),
		load: vi.fn(),
		save: vi.fn(),
		seed: vi.fn(),
		generation: 1
	}),
	ratingsRevision: () => 3
}));

type LoadEvent = Parameters<typeof load>[0];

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
	tmdb_id: 62086,
	title: "Cat's in the Bag...",
	poster_url: '',
	value: 9,
	rated_at: '2026-07-11T10:00:00Z',
	tmdb_vote_average: 8.3,
	release_date: '2008-01-27',
	show_tmdb_id: 1396,
	show_title: 'Breaking Bad',
	season_number: 1,
	episode_number: 2,
	episode_linkable: true
};

const card = (item: RatingEntry) => render(RatingCard, { props: { item } }).body;
/** The caption: the card link's text with tags stripped. */
function caption(html: string): string {
	const link = html.match(/<a[^>]*data-card-link[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '';
	return link
		.replace(/<span class="sr-only">[\s\S]*?<\/span>/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

describe('a card on the Ratings page', () => {
	beforeEach(() => {
		fake.entry = { rating: undefined };
	});

	it('puts the scores in the badge and only the date below the title', () => {
		fake.entry.rating = { value: movie.value, rated_at: movie.rated_at };
		const body = card(movie);
		expect(caption(body)).toBe(`The Matrix ${formatDate(movie.rated_at)}`);
		expect(body).toContain('Your rating: 8 out of 10, Great.');
		expect(body).toContain('<time datetime="2026-12-01T10:00:00Z"');
		expect(body).toContain('TMDB score 8.3.');
		expect(body).toMatch(/href="\/movies\/603"/);
	});

	it("leaves TMDB out when it has no score (and doesn't make one up)", () => {
		fake.entry.rating = { value: movie.value, rated_at: movie.rated_at };
		const body = card({ ...movie, tmdb_vote_average: 0 });
		expect(caption(body)).toBe(`The Matrix ${formatDate(movie.rated_at)}`);
		expect(body).not.toContain('data-community');
		expect(body).toMatch(/data-yours[^>]*>8<\/span>/);
	});

	it('keeps the normal card: the watchlist buttons, and the badge with TMDB’s score', () => {
		const body = card(movie);
		// The rating moved off the bar into the poster's corner badge (2026-12-07).
		expect(body).toContain('aria-label="TMDB score 8.3. Your rating of The Matrix"');
		expect(body).toMatch(/aria-label="[^"]*(watchlist|list)[^"]*The Matrix/i);
		// No score in place of the bar.
		expect(body).not.toMatch(/>\s*8\/10\s*</);
	});

	it.each<RatingEntry>([movie, { ...movie, kind: 'show', tmdb_id: 1396, title: 'Breaking Bad' }])(
		'shows action tooltips without a title tooltip on the $kind card',
		(item) => {
			const body = card(item);
			expect(body).not.toMatch(tooltip(item.title));
			expect(body.match(/<a[^>]*data-card-link[^>]*>/)?.[0]).not.toContain(' title=');
			expect(body).toMatch(tooltip('Mark as watched'));
		}
	);

	it('shows the changed score and date from the picker at once', () => {
		const ratedAt = '2026-12-07T10:00:00Z';
		fake.entry.rating = { value: 3, rated_at: ratedAt };
		const body = card(movie);
		expect(caption(body)).toBe(`The Matrix ${formatDate(ratedAt)}`);
		expect(body).toMatch(/data-yours[^>]*>3<\/span>/);
	});

	it("shows the list's date while the shared state doesn't know the title yet", () => {
		fake.entry.rating = undefined;
		expect(caption(card(movie))).toBe(`The Matrix ${formatDate(movie.rated_at)}`);
	});

	it('clears the date and personal score when the rating is removed', () => {
		fake.entry.rating = null;
		const body = card(movie);
		expect(caption(body)).toBe('The Matrix');
		expect(body).not.toContain('Your rating: 8');
		expect(body).not.toContain('<time');
	});

	it('names an episode with its show and code and opens its page by TMDB ID', () => {
		const body = card(episode);
		expect(caption(body)).toBe(
			`Breaking Bad · S01E02 · Cat's in the Bag... ${formatDate(episode.rated_at)}`
		);
		expect(body).toContain('href="/shows/1396/seasons/1/episodes/2?episodeId=62086"');
		// Its badge rates the episode itself; the watchlist buttons are the show's.
		expect(body).toContain("Your rating of Breaking Bad · S01E02 · Cat's in the Bag...");
		expect(body).toMatch(/aria-label="[^"]*Breaking Bad[^"]*"/);
	});

	it('opens the show for an episode TMDB no longer lists, and still offers the rating picker', () => {
		const body = card({ ...episode, episode_linkable: false });
		const link = body.match(/<a[^>]*href="\/shows\/1396"[^>]*>[\s\S]*?<\/a>/)?.[0];
		expect(link).toContain('<span class="sr-only">Episode unavailable. Opens show.</span>');
		expect(body).not.toMatch(
			tooltip("Breaking Bad · S01E02 · Cat's in the Bag... · Episode unavailable · Opens show")
		);
		expect(caption(body)).toBe(
			`Breaking Bad · S01E02 · Cat's in the Bag... ${formatDate(episode.rated_at)}`
		);
		expect(body).toContain('Your rating of Breaking Bad · S01E02');
	});
});

describe('Ratings page load', () => {
	function event(query: string, fetchFn: typeof fetch): LoadEvent {
		return {
			fetch: fetchFn,
			depends: () => {},
			url: new URL(`http://localhost/ratings${query}`)
		} as unknown as LoadEvent;
	}

	it('asks for the view in the URL and returns it with the page', async () => {
		const asked: string[] = [];
		const fetchFn = (async (input: RequestInfo | URL) => {
			asked.push(String(input));
			return new Response(JSON.stringify({ items: [movie], next_offset: null, total: 1 }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}) as unknown as typeof fetch;
		const data = await load(event('?kind=movie&value=8&sort=title&q=matrix', fetchFn));
		expect(asked).toEqual([
			'/api/v1/ratings?kind=movie&value=8&q=matrix&sort=title&order=asc&limit=50&offset=0'
		]);
		expect(data).toMatchObject({
			ratings: { total: 1 },
			ratingsRequestedAt: 3,
			view: { kinds: ['movie'], values: [8], q: 'matrix', sort: 'title', order: 'asc' }
		});
	});

	it('turns a failed request into an error page', async () => {
		const fetchFn = (async () =>
			new Response(JSON.stringify({ error: { code: 'internal', message: 'x' } }), {
				status: 500,
				headers: { 'Content-Type': 'application/json' }
			})) as unknown as typeof fetch;
		const err = await Promise.resolve(load(event('', fetchFn))).catch((e: unknown) => e);
		expect(isHttpError(err, 500)).toBe(true);
	});
});
