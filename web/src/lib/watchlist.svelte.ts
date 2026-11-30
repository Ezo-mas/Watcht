import { getContext, setContext } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { removeWatchlistItem, saveWatchlistItem, watchlistItem } from './api/watchlist';
import type { WatchlistItem, WatchlistKind } from './api/types';
import { errorMessage } from './errors';

interface Membership {
	item: WatchlistItem | null;
	ready: boolean;
	busy: boolean;
	error: string;
	version: number;
	revision: number;
}

const empty: Membership = {
	item: null,
	ready: false,
	busy: false,
	error: '',
	version: 0,
	revision: 0
};
const context = Symbol('watchlist');
// A request-order marker only; membership stays inside its authenticated layout.
let revision = 0;
export function watchlistRevision() {
	return revision;
}

/** A cache for this authenticated app layout only; shared cards request each title once. */
export function createWatchlistState() {
	let entries = $state<Record<string, Membership>>({});
	const pending = new SvelteMap<string, Promise<void>>();
	let owner: number | null | undefined;
	let generation = $state(0);
	const keyOf = (kind: WatchlistKind, id: number) => `${kind}:${id}`;
	function ensure(kind: WatchlistKind, id: number): Membership {
		return (entries[keyOf(kind, id)] ??= { ...empty });
	}
	function setItem(kind: WatchlistKind, id: number, item: WatchlistItem | null) {
		const entry = ensure(kind, id);
		entry.version++;
		entry.revision = ++revision;
		entry.item = item;
		entry.ready = true;
		entry.error = '';
	}
	async function reconcile(kind: WatchlistKind, id: number, account: number) {
		if (account !== generation) return;
		const entry = ensure(kind, id);
		const version = ++entry.version;
		try {
			const item = await watchlistItem(kind, id);
			if (account === generation && entry.version === version) setItem(kind, id, item);
		} catch (e) {
			if (account === generation && entry.version === version) {
				entry.ready = false;
				entry.error = errorMessage(e);
			}
			throw e;
		}
	}
	return {
		get generation() {
			return generation;
		},
		setOwner(userID: number | null) {
			if (owner === userID) return;
			owner = userID;
			generation++;
			entries = {};
			pending.clear();
		},
		entry(kind: WatchlistKind, id: number): Membership {
			return entries[keyOf(kind, id)] ?? empty;
		},
		removedSince(item: WatchlistItem, requestedAt: number) {
			const entry = entries[keyOf(item.kind, item.tmdb_id)];
			return !!entry && entry.ready && entry.item === null && entry.revision > requestedAt;
		},
		load(kind: WatchlistKind, id: number, retry = false): Promise<void> {
			const key = keyOf(kind, id);
			const current = pending.get(key);
			if (current) return current;
			const entry = ensure(kind, id);
			if (entry.ready && !retry) return Promise.resolve();
			const version = entry.version;
			const account = generation;
			entry.error = '';
			const request = watchlistItem(kind, id)
				.then((item) => {
					if (account === generation && entry.version === version) setItem(kind, id, item);
				})
				.catch((e: unknown) => {
					if (account === generation && entry.version === version) entry.error = errorMessage(e);
				})
				.finally(() => {
					if (pending.get(key) === request) pending.delete(key);
				});
			pending.set(key, request);
			return request;
		},
		seed(items: WatchlistItem[], requestedAt = revision) {
			for (const item of items) {
				const entry = entries[keyOf(item.kind, item.tmdb_id)];
				if (!entry || entry.revision <= requestedAt) setItem(item.kind, item.tmdb_id, item);
			}
		},
		async save(kind: WatchlistKind, id: number, changes: { notes?: string; rank?: number } = {}) {
			const entry = ensure(kind, id);
			if (entry.busy) return;
			// Repeated Add actions cannot rewrite a confirmed saved entry.
			if (entry.ready && entry.item && changes.notes === undefined && changes.rank === undefined)
				return entry.item;
			entry.busy = true;
			const version = ++entry.version;
			const account = generation;
			try {
				const item = await saveWatchlistItem(kind, id, changes);
				if (account !== generation) return;
				if (entry.version === version) setItem(kind, id, item);
				else await reconcile(kind, id, account);
				return entry.item;
			} finally {
				entry.busy = false;
			}
		},
		async remove(kind: WatchlistKind, id: number) {
			const entry = ensure(kind, id);
			if (entry.busy) return;
			entry.busy = true;
			const version = ++entry.version;
			const account = generation;
			try {
				await removeWatchlistItem(kind, id);
				if (account !== generation) return;
				if (entry.version === version) setItem(kind, id, null);
				else await reconcile(kind, id, account);
			} finally {
				entry.busy = false;
			}
		},
		movieMarked(id: number, account = generation) {
			if (account !== generation) return;
			// MarkMovie removes membership atomically, even when its watch merges.
			setItem('movie', id, null);
		}
	};
}

export function provideWatchlist() {
	return setContext(context, createWatchlistState());
}

export function useWatchlist(): ReturnType<typeof createWatchlistState> {
	return getContext(context) ?? createWatchlistState();
}
