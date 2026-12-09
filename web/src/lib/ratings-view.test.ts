import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	byMonth,
	defaultRatingsView,
	flipRatingOrder,
	groupsByMonth,
	isFiltered,
	parseRatingsView,
	pickRatingSort,
	ratingOrderLabel,
	ratingsCount,
	ratingSortLabel,
	ratingsViewQuery,
	searchDebounce,
	toggled,
	type RatingsView
} from './ratings-view';

const parse = (query: string) => parseRatingsView(new URLSearchParams(query));

describe('ratings view in the URL', () => {
	it('defaults to everything, newest rated first, by month, and leaves defaults out', () => {
		expect(parse('')).toEqual(defaultRatingsView);
		expect(ratingsViewQuery(defaultRatingsView)).toBe('');
	});

	it('reads repeated kinds and scores, the title text, sort, order, and grouping', () => {
		const view = parse(
			'q=+bad+&kind=episode&kind=movie&value=8&value=10&sort=value&order=asc&group=merged'
		);
		expect(view).toEqual({
			kinds: ['movie', 'episode'],
			values: [10, 8],
			q: 'bad',
			sort: 'value',
			order: 'asc',
			group: 'merged'
		});
	});

	it('writes a stable query that reads back the same', () => {
		const view: RatingsView = {
			kinds: ['episode', 'show'],
			values: [3, 9],
			q: 'breaking',
			sort: 'title',
			order: 'desc',
			group: 'merged'
		};
		const query = ratingsViewQuery(view);
		expect(query).toBe(
			'q=breaking&kind=show&kind=episode&value=9&value=3&sort=title&order=desc&group=merged'
		);
		expect(parse(query)).toEqual({ ...view, kinds: ['show', 'episode'], values: [9, 3] });
	});

	it("leaves out a sort's natural direction", () => {
		expect(ratingsViewQuery({ ...defaultRatingsView, sort: 'title', order: 'asc' })).toBe(
			'sort=title'
		);
		expect(ratingsViewQuery({ ...defaultRatingsView, order: 'asc' })).toBe('order=asc');
		expect(parse('sort=title').order).toBe('asc');
		expect(parse('sort=release').order).toBe('desc');
	});

	it('drops anything unknown or out of range instead of failing the page', () => {
		const view = parse(
			'kind=season&kind=movie&kind=movie&value=0&value=11&value=7.5&value=x&value=7&value=7&sort=score&order=up&group=year'
		);
		expect(view).toEqual({ ...defaultRatingsView, kinds: ['movie'], values: [7] });
	});

	it('trims the title text and keeps it to 100 characters, like the server', () => {
		expect(parse(`q=${'a'.repeat(150)}`).q).toHaveLength(100);
		expect(parse('q=%20%20').q).toBe('');
		expect(ratingsViewQuery({ ...defaultRatingsView, q: '   ' })).toBe('');
	});
});

describe('ratings view changes', () => {
	it('starts a new sort in its natural direction and names directions by meaning', () => {
		const byTitle = pickRatingSort({ ...defaultRatingsView, order: 'asc' }, 'title');
		expect(byTitle).toMatchObject({ sort: 'title', order: 'asc' });
		expect(ratingSortLabel('title')).toBe('Title');
		expect(ratingOrderLabel(byTitle)).toBe('A to Z');
		expect(ratingOrderLabel(flipRatingOrder(byTitle))).toBe('Z to A');
		expect(ratingOrderLabel(pickRatingSort(defaultRatingsView, 'value'))).toBe('Highest first');
		expect(ratingOrderLabel(defaultRatingsView)).toBe('Newest first');
		expect(ratingSortLabel('rated')).toBe('Date rated');
	});

	it('keeps the other filters when the sort changes', () => {
		const view = { ...defaultRatingsView, kinds: ['show' as const], values: [9], q: 'x' };
		expect(pickRatingSort(view, 'release')).toMatchObject({ kinds: ['show'], values: [9], q: 'x' });
	});

	it('toggles a kind or a score in and out', () => {
		expect(toggled([8, 9], 9)).toEqual([8]);
		expect(toggled([8], 9)).toEqual([8, 9]);
	});

	it('groups by month only when sorted by date rated', () => {
		expect(groupsByMonth(defaultRatingsView)).toBe(true);
		expect(groupsByMonth({ ...defaultRatingsView, group: 'merged' })).toBe(false);
		expect(groupsByMonth({ ...defaultRatingsView, sort: 'title' })).toBe(false);
	});

	it('knows when a list is narrowed and counts ratings', () => {
		expect(isFiltered(defaultRatingsView)).toBe(false);
		expect(isFiltered({ ...defaultRatingsView, q: 'x' })).toBe(true);
		expect(isFiltered({ ...defaultRatingsView, values: [1] })).toBe(true);
		expect(isFiltered({ ...defaultRatingsView, sort: 'title' })).toBe(false);
		expect(ratingsCount(1)).toBe('1 rating');
		expect(ratingsCount(1234)).toBe('1,234 ratings');
	});
});

describe('month groups', () => {
	const items = [
		{ id: 1, rated_at: '2026-12-01T10:00:00Z' },
		{ id: 2, rated_at: '2026-11-30T23:30:00Z' },
		{ id: 3, rated_at: '2026-11-02T08:00:00Z' },
		{ id: 4, rated_at: '2026-10-31T12:00:00Z' }
	];

	it('splits a list in date order into runs by month, keeping the order', () => {
		const groups = byMonth(items, 'UTC');
		expect(groups.map((g) => [g.key, g.label, g.items.map((i) => i.id)])).toEqual([
			['2026-12', 'December 2026', [1]],
			['2026-11', 'November 2026', [2, 3]],
			['2026-10', 'October 2026', [4]]
		]);
	});

	it("uses the given time zone's month", () => {
		// 23:30 UTC on 30 November is already December in Vilnius.
		const groups = byMonth(items, 'Europe/Vilnius');
		expect(groups[0]).toMatchObject({ key: '2026-12' });
		expect(groups[0].items.map((i) => i.id)).toEqual([1, 2]);
	});

	it('keeps a card re-rated on the page under the month it was loaded in', () => {
		const rerated = { id: 5, rated_at: '2027-01-05T10:00:00Z', listed_at: '2026-11-15T10:00:00Z' };
		const groups = byMonth([items[0], items[1], rerated, items[2]], 'UTC');
		expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([
			['2026-12', [1]],
			['2026-11', [2, 5, 3]]
		]);
	});

	it('keeps an item with an unreadable date under a heading of its own', () => {
		const groups = byMonth([...items.slice(0, 1), { id: 9, rated_at: 'soon' }], 'UTC');
		expect(groups.map((g) => g.label)).toEqual(['December 2026', 'Unknown date']);
	});
});

describe('the title filter timer', () => {
	afterEach(() => vi.useRealTimers());

	it('builds on the view when it fires, keeping a filter clicked while typing', () => {
		vi.useFakeTimers();
		let view: RatingsView = parseRatingsView(new URLSearchParams());
		const apply = vi.fn((next: RatingsView) => (view = next));
		const search = searchDebounce(() => view, apply);
		search.typed(' matrix ');
		expect(search.pending).toBe(true);
		// A kind clicked before the timer fires (the page's asked-for view).
		view = { ...view, kinds: ['movie'] };
		vi.advanceTimersByTime(299);
		expect(apply).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(apply).toHaveBeenCalledExactlyOnceWith({ ...view, q: 'matrix' });
		expect(view.kinds).toEqual(['movie']);
		expect(search.pending).toBe(false);
	});

	it('waits for typing to stop, and asks nothing when the text is already the view', () => {
		vi.useFakeTimers();
		const view = { ...parseRatingsView(new URLSearchParams()), q: 'dune' };
		const apply = vi.fn();
		const search = searchDebounce(() => view, apply);
		search.typed('du');
		vi.advanceTimersByTime(200);
		search.typed('dune ');
		vi.advanceTimersByTime(300);
		expect(apply).not.toHaveBeenCalled();
		search.typed('x');
		search.cancel();
		vi.advanceTimersByTime(300);
		expect(apply).not.toHaveBeenCalled();
	});
});
