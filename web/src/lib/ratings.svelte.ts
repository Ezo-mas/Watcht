import { getContext, setContext } from 'svelte';
import { getRating, removeRating, setRating } from './api/ratings';
import type { Rating, RatingKind } from './api/types';
import { errorMessage } from './errors';

interface Entry {
	rating: Rating | null | undefined;
	busy: boolean;
	loadError: string;
}

const context = Symbol('ratings');
const empty: Entry = { rating: undefined, busy: false, loadError: '' };

export interface RatingTarget {
	kind: RatingKind;
	tmdbId: number;
	title: string;
}

export function createRatingState() {
	let owner: number | null | undefined;
	let generation = $state(0);
	let entries = $state<Record<string, Entry>>({});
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
			entry.busy = true;
			entry.loadError = '';
			try {
				const rating = await getRating(kind, id);
				if (account === generation) entry.rating = rating;
			} catch (e) {
				if (account === generation) entry.loadError = errorMessage(e);
			} finally {
				entry.busy = false;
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
				return true;
			} finally {
				entry.busy = false;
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
