import { getContext, setContext } from 'svelte';
import { lookupRatings, removeRating, setRating } from './api/ratings';
import type { Rating, RatingKind } from './api/types';
import { errorMessage } from './errors';
import { createLookupBatch } from './lookup-batch';

interface Entry {
	rating: Rating | null | undefined;
	busy: boolean;
	loadError: string;
	/** The clock value of this title's last answer; list snapshots requested before it are stale. */
	stamp: number;
	/** The clock value when the pending read was queued; 0 when none is. */
	reading: number;
}

const context = Symbol('ratings');
const empty: Entry = { rating: undefined, busy: false, loadError: '', stamp: 0, reading: 0 };
// One request-order clock. Page loads read it before fetching, outside the layout's context.
let clock = 0;
export function ratingsRevision() {
	return clock;
}

/** A rated title as the ratings list returns it, to fill the state without asking again. */
export interface RatedTitle {
	kind: RatingKind;
	tmdb_id: number;
	value: number;
	rated_at: string;
}

export interface RatingTarget {
	kind: RatingKind;
	tmdbId: number;
	title: string;
}

export function createRatingState() {
	let owner: number | null | undefined;
	let generation = $state(0);
	let entries = $state<Record<string, Entry>>({});
	function newBatch() {
		const account = generation;
		return createLookupBatch<RatingKind, Rating | null>(async (targets) => {
			if (account !== generation) return targets.map(() => null);
			const result = await lookupRatings(targets);
			return targets.map((target) => result[`${target.kind}s`][target.id]);
		});
	}
	let lookup = newBatch();
	const keyOf = (kind: RatingKind, id: number) => `${kind}:${id}`;

	function ensure(kind: RatingKind, id: number): Entry {
		const key = keyOf(kind, id);
		// Read the proxy back from state, including when creating the entry.
		entries[key] ??= { ...empty };
		return entries[key];
	}

	return {
		get generation() {
			return generation;
		},
		setOwner(id: number | null) {
			if (owner === id) return;
			owner = id;
			generation++;
			lookup = newBatch();
			entries = {};
		},
		entry(kind: RatingKind, id: number): Readonly<Entry> {
			return entries[keyOf(kind, id)] ?? empty;
		},
		async load(kind: RatingKind, id: number) {
			if (owner == null) return;
			const entry = ensure(kind, id);
			if (entry.busy) return;
			const account = generation;
			// Count the read when queued, so a list requested later can settle it.
			const mine = ++clock;
			entry.busy = true;
			entry.reading = mine;
			entry.loadError = '';
			try {
				const rating = await lookup(kind, id);
				// Not if a newer list settled this title meanwhile (seed).
				if (account === generation && entry.reading === mine) {
					entry.rating = rating;
					entry.stamp = ++clock;
				}
			} catch (e) {
				if (account === generation && entry.reading === mine) entry.loadError = errorMessage(e);
			} finally {
				if (entry.reading === mine) {
					entry.busy = false;
					entry.reading = 0;
				}
			}
		},
		async save(kind: RatingKind, id: number, value: number | null) {
			if (owner == null) return false;
			const entry = ensure(kind, id);
			if (entry.busy || entry.rating === undefined || entry.loadError) return false;
			const account = generation;
			entry.busy = true;
			try {
				let rating = null;
				if (value === null) await removeRating(kind, id);
				else rating = await setRating(kind, id, value);
				if (account !== generation) return false;
				entry.rating = rating;
				entry.loadError = '';
				entry.stamp = ++clock;
				return true;
			} finally {
				entry.busy = false;
			}
		},
		/**
		 * Fills ratings from a list page (the Ratings page), so its cards
		 * don't each ask again. `requestedAt` is ratingsRevision() read
		 * before the page was requested: a title read or changed since then
		 * keeps its newer answer, and one being saved is left alone. A read
		 * queued before the list was requested is older than the list: the
		 * list settles the title and that read's answer is dropped.
		 */
		seed(items: RatedTitle[], requestedAt: number, account = generation) {
			if (owner == null || account !== generation) return;
			for (const item of items) {
				const entry = ensure(item.kind, item.tmdb_id);
				if (entry.stamp > requestedAt) continue;
				// Busy without a read is a save; a read queued after the list was requested is newer.
				if (entry.busy && !(entry.reading > 0 && entry.reading <= requestedAt)) continue;
				entry.busy = false;
				entry.reading = 0;
				entry.rating = { value: item.value, rated_at: item.rated_at };
				entry.loadError = '';
				entry.stamp = ++clock;
			}
		}
	};
}

export function provideRatings() {
	return setContext(context, createRatingState());
}

export function useRatings(): ReturnType<typeof createRatingState> {
	return getContext(context) ?? createRatingState();
}
