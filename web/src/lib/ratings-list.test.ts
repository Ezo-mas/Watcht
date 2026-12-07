import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api/client';
import { ratingsPage } from './api/ratings';
import type { RatingEntry, RatingsPage } from './api/types';
import {
	RatingsList,
	ratingChanged,
	type ListHost,
	type ListedRating
} from './ratings-list.svelte';
import { parseRatingsView } from './ratings-view';

vi.mock('./api/ratings', () => ({ ratingsPage: vi.fn() }));

const movie = (id: number, value = 8, rated_at = '2026-12-01T10:00:00Z'): RatingEntry => ({
	kind: 'movie',
	tmdb_id: id,
	title: `Movie ${id}`,
	poster_url: '',
	value,
	rated_at,
	tmdb_vote_average: 7,
	release_date: ''
});

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => (resolve = done));
	return { promise, resolve };
}

/** A page's list: items, offset, and total, reset by `reload`. */
function host(page: RatingsPage) {
	const state = {
		items: page.items as ListedRating[],
		offset: page.next_offset,
		total: page.total,
		loaded: page,
		view: parseRatingsView(new URLSearchParams()),
		generation: 1,
		seed: vi.fn()
	};
	return {
		state: state as ListHost & typeof state,
		reload(next: RatingsPage) {
			state.loaded = next;
			state.items = next.items;
			state.offset = next.next_offset;
			state.total = next.total;
		}
	};
}

const ids = (items: ListedRating[]) => items.map((i) => i.tmdb_id);

describe("the Ratings page's list", () => {
	beforeEach(() => vi.resetAllMocks());

	it('patches a re-rated card in place, keeping the month it was loaded under', () => {
		const { state } = host({ items: [movie(1), movie(2), movie(3)], next_offset: 50, total: 120 });
		const list = new RatingsList(state);
		const change = list.changed('movie', 2, { value: 4, rated_at: '2027-01-02T10:00:00Z' });
		expect(change).toEqual({ type: 'patched' });
		expect(ids(state.items)).toEqual([1, 2, 3]);
		expect(state.items[1]).toMatchObject({
			value: 4,
			rated_at: '2027-01-02T10:00:00Z',
			listed_at: '2026-12-01T10:00:00Z'
		});
		// A second re-rate keeps the first load's date.
		list.changed('movie', 2, { value: 5, rated_at: '2027-02-02T10:00:00Z' });
		expect(state.items[1].listed_at).toBe('2026-12-01T10:00:00Z');
		// Nothing else moves: not the next page, nor the count.
		expect(state.offset).toBe(50);
		expect(state.total).toBe(120);
	});

	it('takes a removed card out, the next page one earlier, and names the card to focus', () => {
		const { state } = host({ items: [movie(1), movie(2), movie(3)], next_offset: 50, total: 120 });
		const list = new RatingsList(state);
		const third = state.items[2];
		expect(list.changed('movie', 2, null)).toEqual({ type: 'removed', next: third });
		expect(ids(state.items)).toEqual([1, 3]);
		expect(state.offset).toBe(49);
		expect(state.total).toBe(119);
		// The last card: focus goes to the one before it.
		expect(list.changed('movie', 3, null)).toMatchObject({ next: { tmdb_id: 1 } });
		expect(list.changed('movie', 1, null)).toEqual({ type: 'removed', next: undefined });
		expect(state.items).toEqual([]);
		expect(state.offset).toBe(47);
		expect(state.total).toBe(117);
	});

	it("leaves the offset alone on the last page and ignores titles that aren't listed", () => {
		const { state } = host({ items: [movie(1), movie(2)], next_offset: null, total: 2 });
		const list = new RatingsList(state);
		expect(list.changed('show', 1, null)).toBeNull();
		expect(list.changed('movie', 9, { value: 3, rated_at: '2026-12-02T10:00:00Z' })).toBeNull();
		expect(state.total).toBe(2);
		list.changed('movie', 1, null);
		expect(state.offset).toBeNull();
		expect(state.total).toBe(1);
	});

	it('loads more after the cards shown, seeding them, and drops repeats', async () => {
		const { state } = host({ items: [movie(1), movie(2)], next_offset: 2, total: 4 });
		vi.mocked(ratingsPage).mockResolvedValueOnce({
			items: [movie(2), movie(3), movie(4)],
			next_offset: null,
			total: 4
		});
		const list = new RatingsList(state);
		const fresh = await list.more();
		expect(ratingsPage).toHaveBeenCalledExactlyOnceWith(state.view, 2, 50);
		expect(ids(fresh ?? [])).toEqual([3, 4]);
		expect(ids(state.items)).toEqual([1, 2, 3, 4]);
		expect(state.offset).toBeNull();
		expect(state.seed).toHaveBeenCalledOnce();
	});

	it('drops a page that answers after a new load, even one with the same view', async () => {
		const { state, reload } = host({ items: [movie(1)], next_offset: 1, total: 3 });
		const answer = deferred<RatingsPage>();
		vi.mocked(ratingsPage).mockReturnValueOnce(answer.promise);
		const list = new RatingsList(state);
		const loading = list.more();
		// A reload (an invalidation from elsewhere) with the same view and items.
		reload({ items: [movie(1)], next_offset: 1, total: 3 });
		answer.resolve({ items: [movie(2)], next_offset: null, total: 3 });
		expect(await loading).toBeNull();
		expect(ids(state.items)).toEqual([1]);
		expect(state.offset).toBe(1);
		expect(list.busy).toBe(false);
	});

	it('drops a page that answers after a card was removed (its offset is one off)', async () => {
		const { state } = host({ items: [movie(1), movie(2)], next_offset: 2, total: 4 });
		const answer = deferred<RatingsPage>();
		vi.mocked(ratingsPage).mockReturnValueOnce(answer.promise);
		const list = new RatingsList(state);
		const loading = list.more();
		list.changed('movie', 1, null);
		answer.resolve({ items: [movie(4)], next_offset: null, total: 4 });
		expect(await loading).toBeNull();
		expect(ids(state.items)).toEqual([2]);
		expect(state.offset).toBe(1);
	});

	it("keeps a failure for the list it was for, and not a replaced one's", async () => {
		const { state, reload } = host({ items: [movie(1)], next_offset: 1, total: 2 });
		vi.mocked(ratingsPage).mockRejectedValueOnce(new ApiError(503, 'unavailable', 'offline'));
		const list = new RatingsList(state);
		await list.more();
		expect(list.problem).toBe('offline');
		const answer = deferred<RatingsPage>();
		vi.mocked(ratingsPage).mockReturnValueOnce(
			answer.promise.then(() => Promise.reject(new Error('late')))
		);
		const loading = list.more();
		expect(list.problem).toBe('');
		reload({ items: [movie(1)], next_offset: 1, total: 2 });
		answer.resolve({ items: [], next_offset: null, total: 0 });
		await loading;
		expect(list.problem).toBe('');
	});
});

describe('after a rating changes', () => {
	it('patches the Ratings page around the control instead of reloading', async () => {
		const handler = vi.fn();
		const reload = vi.fn(async () => {});
		const rating = { value: 7, rated_at: '2026-12-07T10:00:00Z' };
		await ratingChanged(handler, 'episode', 62086, rating, reload);
		expect(handler).toHaveBeenCalledExactlyOnceWith('episode', 62086, rating);
		expect(reload).not.toHaveBeenCalled();
	});

	it('reloads the ratings list anywhere else', async () => {
		const reload = vi.fn(async () => {});
		await ratingChanged(undefined, 'movie', 603, null, reload);
		expect(reload).toHaveBeenCalledOnce();
	});
});
