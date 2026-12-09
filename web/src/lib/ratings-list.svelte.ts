// The Ratings page's list: loading more, and keeping its cards in step
// with ratings changed on the page itself. Those are applied here instead
// of reloading the list, which would drop the pages loaded so far, the
// scroll position, and focus (DESIGN.md, Ratings).
//
// The page owns `items`, `offset`, and `total` (they reset with each load)
// and passes them in through a host, like the watchlist's WatchlistOrder.
// A request remembers which load it started under (a stamp): a new view or
// a reload replaces the list, and a late answer for the old one must not
// change the new one.

import { getContext, setContext } from 'svelte';
import { ratingsPage } from './api/ratings';
import type { Rating, RatingEntry, RatingKind, RatingsPage } from './api/types';
import { errorMessage } from './errors';
import { ratingsRevision, type RatedTitle } from './ratings.svelte';
import type { RatingsView } from './ratings-view';

/**
 * A card on the page. `listed_at` is the date it was loaded with, kept
 * after a re-rate so the card stays under its month until the next load.
 */
export type ListedRating = RatingEntry & { listed_at?: string };

export interface ListHost {
	items: ListedRating[];
	offset: number | null;
	total: number;
	/** The page the current load returned: a new object for every load (a new view, a reload). */
	readonly loaded: RatingsPage;
	readonly view: RatingsView;
	/** The signed-in account's generation (`useRatings().generation`). */
	readonly generation: number;
	seed(items: RatedTitle[], requestedAt: number): void;
}

/** Which list a request belongs to. */
export interface ListStamp {
	loaded: RatingsPage;
	generation: number;
}

/** A title's key on the page (and in its card ids). */
export function ratingKey(item: { kind: RatingKind; tmdb_id: number }): string {
	return `${item.kind}-${item.tmdb_id}`;
}

/** What a change did to the list. */
export type ListChange =
	| { type: 'patched' }
	/** The card left; `next` is the card to move focus to (none when the list is now empty). */
	| { type: 'removed'; next: ListedRating | undefined }
	| null;

export class RatingsList {
	/** Load more is running. */
	busy = $state(false);
	problem = $state('');
	#host: ListHost;
	/** Bumped when a card leaves here; a page requested before that is dropped. */
	#version = 0;

	constructor(host: ListHost) {
		this.#host = host;
	}

	stamp(): ListStamp {
		return { loaded: this.#host.loaded, generation: this.#host.generation };
	}

	/** Whether the page still shows the list the stamp was taken from. */
	current(stamp: ListStamp): boolean {
		return stamp.loaded === this.#host.loaded && stamp.generation === this.#host.generation;
	}

	/** A new load (a view or a reload) clears the last Load more error. */
	reset() {
		this.problem = '';
	}

	/**
	 * A rating changed on this page. A new score patches its card where it
	 * is: it stays in its place and month, and in a filtered view even if
	 * it no longer matches, until the next view change or reload. A removed
	 * rating takes its card out, and the next page starts one earlier.
	 */
	changed(kind: RatingKind, id: number, rating: Rating | null): ListChange {
		const host = this.#host;
		const at = host.items.findIndex((i) => i.kind === kind && i.tmdb_id === id);
		if (at < 0) return null;
		if (rating) {
			host.items = host.items.map((item, i) =>
				i === at
					? {
							...item,
							value: rating.value,
							rated_at: rating.rated_at,
							listed_at: item.listed_at ?? item.rated_at
						}
					: item
			);
			return { type: 'patched' };
		}
		this.#version++;
		const next = host.items[at + 1] ?? host.items[at - 1];
		host.items = host.items.filter((_, i) => i !== at);
		if (host.offset !== null) host.offset = Math.max(0, host.offset - 1);
		host.total = Math.max(0, host.total - 1);
		return { type: 'removed', next };
	}

	/** Load more: the titles it added, or null (none, or the list changed meanwhile). */
	async more(limit = 50): Promise<ListedRating[] | null> {
		const host = this.#host;
		if (host.offset === null || this.busy) return null;
		const stamp = this.stamp();
		const started = this.#version;
		const requestedAt = ratingsRevision();
		this.busy = true;
		this.problem = '';
		try {
			const next = await ratingsPage(host.view, host.offset, limit);
			// A removal, a new view or reload, or another account meanwhile.
			if (started !== this.#version || !this.current(stamp)) return null;
			// A throwaway lookup, never read reactively.
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const seen = new Set(host.items.map(ratingKey));
			const fresh = next.items.filter((item) => !seen.has(ratingKey(item)));
			host.seed(fresh, requestedAt);
			host.items = [...host.items, ...fresh];
			host.offset = next.next_offset;
			return fresh;
		} catch (e) {
			if (this.current(stamp)) this.problem = errorMessage(e);
			return null;
		} finally {
			this.busy = false;
		}
	}
}

/** Told about a rating saved or removed from a card on the page around it. */
export type RatingChangeHandler = (kind: RatingKind, id: number, rating: Rating | null) => void;

const context = Symbol('ratings-list');

/** The Ratings page: changes made on it go to its list instead of reloading it. */
export function provideRatingsList(handler: RatingChangeHandler) {
	setContext(context, handler);
}

/** The Ratings page's handler around a component, if any; call while it initialises. */
export function ratingsListHere(): RatingChangeHandler | undefined {
	return getContext<RatingChangeHandler | undefined>(context);
}

/**
 * After a rating is saved or removed: the Ratings page around the control
 * (`handler`, from ratingsListHere) patches its list; anywhere else,
 * `reload` (invalidating `app:ratings`) runs, so the list is fresh when
 * it's next shown.
 */
export async function ratingChanged(
	handler: RatingChangeHandler | undefined,
	kind: RatingKind,
	id: number,
	rating: Rating | null,
	reload: () => Promise<void>
) {
	if (handler) handler(kind, id, rating);
	else await reload();
}
