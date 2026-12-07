import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { Rating } from '../api/types';
import RatingsBand from './RatingsBand.svelte';
import StripRating from './StripRating.svelte';
import YourRating from './YourRating.svelte';

const fake = vi.hoisted(() => ({
	entry: { rating: undefined as Rating | null | undefined, busy: false, loadError: '', stamp: 1 }
}));

vi.mock('../ratings.svelte', () => ({
	useRatings: () => ({
		entry: () => fake.entry,
		load: vi.fn(),
		save: vi.fn(),
		seed: vi.fn(),
		generation: 1
	})
}));

const target = { kind: 'movie' as const, tmdbId: 603, title: 'The Matrix' };
const eight: Rating = { value: 8, rated_at: '2026-12-01T10:00:00Z' };

/** The bar's rating button (the first button: the dialog renders nothing while closed). */
function button(html: string): string {
	return html.match(/<button[^>]*>/)?.[0] ?? '';
}
function tooltip(html: string): string {
	return (html.match(/<div[^>]*role="tooltip"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

describe('the card bar star (StripRating)', () => {
	beforeEach(() => {
		fake.entry = { rating: undefined, busy: false, loadError: '', stamp: 1 };
	});

	it("opens your rating as a dialog and keeps TMDB's score on the bar", () => {
		fake.entry.rating = eight;
		const { body } = render(StripRating, { props: { rating: '83%', target } });
		const tag = button(body);
		expect(tag).toContain('aria-haspopup="dialog"');
		expect(tag).toContain('aria-expanded="false"');
		expect(tag).toContain(
			'aria-label="TMDB rating 83%. Your rating: 8 out of 10. Change your rating of The Matrix"'
		);
		expect(body).toMatch(/<span aria-hidden="true">83%<\/span>/);
		// Rated: a filled gold star.
		expect(body).toContain('fill-on-screen-rated');
		expect(tooltip(body)).toBe('Your rating: 8');
		// The tooltip only repeats the name.
		expect(body).toMatch(
			/role="tooltip"[^>]*aria-hidden="true"|aria-hidden="true"[^>]*role="tooltip"/
		);
		expect(body).toContain('<dialog');
	});

	it('offers "Rate it" with an outline star when you have not rated the title', () => {
		fake.entry.rating = null;
		const { body } = render(StripRating, { props: { rating: '67%', target } });
		expect(button(body)).toContain('aria-label="TMDB rating 67%. Rate The Matrix"');
		expect(body).not.toContain('fill-on-screen-rated');
		expect(body).toContain('fill-none text-on-screen-muted');
		expect(tooltip(body)).toBe('Rate it');
	});

	it("claims nothing while your rating is loading or couldn't be read", () => {
		const loading = render(StripRating, { props: { rating: '67%', target } }).body;
		expect(button(loading)).toContain('aria-label="TMDB rating 67%. Your rating of The Matrix"');
		expect(tooltip(loading)).toBe('Your rating');
		expect(loading).not.toContain('fill-on-screen-rated');
		fake.entry.loadError = 'Server error';
		const failed = render(StripRating, { props: { rating: '67%', target } }).body;
		expect(button(failed)).toContain('aria-label="TMDB rating 67%. Your rating of The Matrix"');
	});

	it('is still there, a star alone, when TMDB has no score', () => {
		fake.entry.rating = null;
		const { body } = render(StripRating, { props: { rating: '', target } });
		expect(button(body)).toContain('aria-label="Rate The Matrix"');
		expect(body).not.toContain('%</span>');
	});
});

describe('the rating menu (YourRating in a card dialog)', () => {
	beforeEach(() => {
		fake.entry = { rating: eight, busy: false, loadError: '', stamp: 1 };
	});

	it('shows the stars at your score, its word, the date, and removal', () => {
		const { body } = render(YourRating, { props: { ...target, variant: 'menu' } });
		expect(body).toContain('aria-label="Your rating for The Matrix"');
		expect(body).toContain('aria-valuenow="8"');
		expect(body).toMatch(/>8<\/span>/);
		expect(body).toContain('Great');
		expect(body).toMatch(/Rated <time datetime="2026-12-01T10:00:00Z">1 Dec 2026<\/time>/);
		expect(body).toMatch(/<button[^>]*>[\s\S]*?Remove rating\s*<\/button>/);
		// The old 1–10 grid of buttons is gone.
		expect(body).not.toContain('aria-pressed');
		expect(body).not.toContain('out of 10"');
	});

	it('says "Not rated yet" and offers no removal before you rate', () => {
		fake.entry.rating = null;
		const { body } = render(YourRating, { props: { ...target, variant: 'menu' } });
		expect(body).toContain('Not rated yet');
		expect(body).toContain('aria-valuetext="Not rated"');
		expect(body).not.toContain('Remove rating');
	});

	it("keeps the stars off while loading, and offers Try again when the rating can't be read", () => {
		fake.entry.rating = undefined;
		const loading = render(YourRating, { props: { ...target, variant: 'menu' } }).body;
		expect(loading).toContain('Loading…');
		expect(loading).toContain('aria-disabled="true"');
		fake.entry.loadError = 'Server error';
		const failed = render(YourRating, { props: { ...target, variant: 'menu' } }).body;
		expect(failed).toContain('Server error');
		expect(failed).toMatch(/<button[^>]*>Try again<\/button>/);
	});
});

describe('your rating in the ratings band', () => {
	beforeEach(() => {
		fake.entry = { rating: eight, busy: false, loadError: '', stamp: 1 };
	});

	const tmdb = { site: 'tmdb' as const, label: 'TMDB', score: '8.3', outOf: '10', votes: 100 };

	it("follows TMDB's score: a You mark, the stars, the word, and a remove button", () => {
		const { body } = render(RatingsBand, { props: { ratings: [tmdb], yours: target } });
		const sources = body.indexOf('aria-label="Ratings"');
		const yours = body.indexOf('aria-label="Your rating"');
		expect(sources).toBeGreaterThan(-1);
		expect(yours).toBeGreaterThan(sources);
		expect(body).toContain('>YOU</span>');
		expect(body).toContain('role="slider"');
		expect(body).toContain('Great');
		expect(body).toContain('aria-label="Remove your rating for The Matrix"');
	});

	it('says "Rate it" unrated, and shows your stars even when TMDB has no score', () => {
		fake.entry.rating = null;
		const { body } = render(RatingsBand, { props: { ratings: [], yours: target } });
		expect(body).not.toContain('aria-label="Ratings"');
		expect(body).toContain('Rate it');
		expect(body).not.toContain('Remove your rating');
	});
});
