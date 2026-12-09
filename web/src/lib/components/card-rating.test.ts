import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { Rating } from '../api/types';
import { badgeView, communityText } from '../card-rating';
import { formatDate } from '../format';
import CardRating from './CardRating.svelte';
import RatingsBand from './RatingsBand.svelte';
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
const tmdb = (value: number) => ({ value, source: 'TMDB' });
const eight: Rating = { value: 8, rated_at: '2026-12-01T10:00:00Z' };

const text = (html: string) =>
	html
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
/** The badge's button (the first button: the dialog renders nothing while closed). */
function button(html: string): string {
	return html.match(/<button[^>]*>/)?.[0] ?? '';
}
/** The text of a badge slot (data-community, data-yours), up to the next slot or the button's end. */
function slot(html: string, name: string): string | null {
	const at = html.indexOf(`data-${name}`);
	if (at < 0) return null;
	const rest = html.slice(html.indexOf('>', at) + 1);
	const ends = [rest.indexOf('data-'), rest.indexOf('</button>')].filter((i) => i >= 0);
	return text(rest.slice(0, Math.min(...ends)).replace(/<[^>]*$/, ''));
}
function tooltip(html: string): string {
	return text(html.match(/<div[^>]*role="tooltip"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '');
}

describe('the badge view (badgeView)', () => {
	it('shows the community score to one decimal, and leaves it out at 0', () => {
		expect(communityText(tmdb(7.66))).toBe('7.7');
		expect(communityText(tmdb(0))).toBe('');
		expect(communityText(undefined)).toBe('');
	});

	it('names both scores when rated, and what a click does', () => {
		const view = badgeView({ rating: eight, loadError: '' }, 'The Matrix', tmdb(8.25));
		expect(view.yours).toBe(8);
		expect(view.name).toBe(
			'TMDB score 8.3. Your rating: 8 out of 10, Great. Change your rating of The Matrix'
		);
		expect(view.tip).toEqual(['TMDB 8.3', 'Your rating 8, Great']);
	});

	it('offers to rate when unrated, and drops the community part without a score', () => {
		const view = badgeView({ rating: null, loadError: '' }, 'The Matrix', tmdb(0));
		expect(view.yours).toBeNull();
		expect(view.community).toBe('');
		expect(view.name).toBe('Rate The Matrix');
		expect(view.tip).toEqual(['Rate it']);
	});

	it('claims nothing while your rating is loading or could not be read', () => {
		for (const entry of [
			{ rating: undefined, loadError: '' },
			{ rating: null, loadError: 'Server error' }
		]) {
			const view = badgeView(entry, 'The Matrix', tmdb(7.7));
			expect(view.yours).toBeUndefined();
			expect(view.name).toBe('TMDB score 7.7. Your rating of The Matrix');
			expect(view.tip).toEqual(['TMDB 7.7', 'Your rating']);
		}
	});

	it('does not offer "Rate" without a community score when your rating could not be read', () => {
		const view = badgeView({ rating: undefined, loadError: 'Server error' }, 'The Matrix', tmdb(0));
		expect(view.failed).toBe(true);
		expect(view.name).toBe('Your rating of The Matrix');
	});
});

describe('the card rating badge (CardRating)', () => {
	beforeEach(() => {
		fake.entry = { rating: undefined, busy: false, loadError: '', stamp: 1 };
	});

	it('rated: the community score on top, your gold score under it; opens the rating menu', () => {
		fake.entry.rating = eight;
		const { body } = render(CardRating, { props: { target, community: tmdb(8.25) } });
		const tag = button(body);
		expect(tag).toContain('aria-haspopup="dialog"');
		expect(tag).toContain('aria-expanded="false"');
		expect(tag).toContain(
			'aria-label="TMDB score 8.3. Your rating: 8 out of 10, Great. Change your rating of The Matrix"'
		);
		expect(slot(body, 'community')).toBe('8.3');
		expect(slot(body, 'yours')).toBe('8');
		expect(body.indexOf('data-community')).toBeLessThan(body.indexOf('data-yours'));
		expect(body).toContain('text-on-screen-rated');
		expect(body).not.toContain('<svg');
		expect(body).not.toContain('role="slider"');
		expect(tooltip(body)).toBe('TMDB 8.3 Your rating 8, Great');
		expect(body).toContain('<dialog');
	});

	it('unrated: the community score and a collapsed "Rate"', () => {
		fake.entry.rating = null;
		const { body } = render(CardRating, { props: { target, community: tmdb(7.7) } });
		expect(button(body)).toContain('aria-label="TMDB score 7.7. Rate The Matrix"');
		expect(slot(body, 'community')).toBe('7.7');
		expect(slot(body, 'yours')).toBe('Rate');
		expect(body).toContain('grid-rows-[0fr]');
		expect(body).toContain('group-hover/rating:grid-rows-[1fr]');
		expect(body).toContain('group-focus-visible/rating:grid-rows-[1fr]');
		expect(body).toContain('group-aria-expanded/rating:grid-rows-[1fr]');
		expect(body).not.toContain('<svg');
	});

	it('leaves the community slot out when TMDB has no score', () => {
		fake.entry.rating = null;
		const { body } = render(CardRating, { props: { target, community: tmdb(0) } });
		expect(slot(body, 'community')).toBeNull();
		expect(button(body)).toContain('aria-label="Rate The Matrix"');
		expect(slot(body, 'yours')).toBe('Rate');
		expect(body).not.toContain('grid-rows-[0fr]');
	});

	it('keeps the community score alone until it knows whether the title is rated', () => {
		const { body } = render(CardRating, { props: { target, community: tmdb(8) } });
		expect(slot(body, 'community')).toBe('8.0');
		expect(slot(body, 'yours')).toBeNull();
	});

	it('keeps a visible Rate button while loading a title with no community score', () => {
		const { body } = render(CardRating, { props: { target } });
		expect(button(body)).toContain('aria-label="Rate The Matrix"');
		expect(slot(body, 'yours')).toBe('Rate');
	});
});

describe('the rating menu (YourRating in a card dialog)', () => {
	beforeEach(() => {
		fake.entry = { rating: eight, busy: false, loadError: '', stamp: 1 };
	});

	it('shows the stars at your score, its word, the date, and removal without a confirm', () => {
		const { body } = render(YourRating, { props: { ...target, variant: 'menu' } });
		expect(body).toContain('aria-label="Your rating for The Matrix"');
		expect(body).toContain('aria-valuenow="8"');
		expect(body).toMatch(/>8<\/span>/);
		expect(body).toContain('Great');
		// In the runtime's locale, as the menu shows it ("1 Dec 2026" in en-GB).
		expect(body).toContain(
			`Rated <time datetime="2026-12-01T10:00:00Z">${formatDate('2026-12-01T10:00:00Z')}</time>`
		);
		expect(body).toMatch(/<button[^>]*>[\s\S]*?Remove rating\s*<\/button>/);
		// Removal is immediate (Undo is in its toast): no confirm question.
		expect(body).not.toContain('Remove your 8/10');
		expect(body).not.toContain('role="group"');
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

	const source = { site: 'tmdb' as const, label: 'TMDB', score: '8.3', outOf: '10', votes: 100 };

	/** The band's own line, without the picker popover after it. */
	function line(body: string): string {
		return body.slice(0, body.indexOf('popover="auto"'));
	}

	it("follows TMDB's score: a You mark and a compact button that opens the stars above it", () => {
		const { body } = render(RatingsBand, { props: { ratings: [source], yours: target } });
		const sources = body.indexOf('aria-label="Ratings"');
		const yours = body.indexOf('aria-label="Your rating"');
		expect(sources).toBeGreaterThan(-1);
		expect(yours).toBeGreaterThan(sources);
		expect(body).toContain('>YOU</span>');
		const trigger =
			body.match(/<button[^>]*aria-label="Your rating: 8 out of 10, Great[^"]*"[^>]*>/)?.[0] ?? '';
		expect(trigger).toContain('popovertarget=');
		expect(trigger).toContain('aria-haspopup="dialog"');
		expect(line(body)).toMatch(/>8<\/span>/);
		expect(line(body)).toContain('Great');
		// No star line inline in the band any more: the slider is in the popover.
		expect(line(body)).not.toContain('role="slider"');
		expect(body).toContain('role="slider"');
		// No separate remove button or confirm: removal is the picker's row, at once.
		expect(body).not.toContain('aria-label="Remove your rating for The Matrix"');
		expect(body).not.toContain('Remove your 8/10');
		expect(body).toMatch(/Remove rating\s*<\/button>/);
	});

	it('says "Rate" unrated, and shows the button even when TMDB has no score', () => {
		fake.entry.rating = null;
		const { body } = render(RatingsBand, { props: { ratings: [], yours: target } });
		expect(body).not.toContain('aria-label="Ratings"');
		expect(body).toContain('aria-label="Rate The Matrix"');
		expect(line(body)).toMatch(/>Rate<\/span>/);
		expect(body).not.toContain('Remove rating');
	});
});
