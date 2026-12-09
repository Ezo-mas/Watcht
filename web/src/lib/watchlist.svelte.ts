import { getContext, setContext } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import {
	lookupWatchlist,
	removeWatchlistItem,
	saveWatchlistItem,
	watchlistItem
} from './api/watchlist';
import type { WatchlistItem, WatchlistKind } from './api/types';
import { errorMessage } from './errors';
import { createLookupBatch } from './lookup-batch';

interface Entry {
	item: WatchlistItem | null;
	ready: boolean;
	busy: boolean;
	error: string;
	/** The clock value of this title's last change; responses requested before it are stale. */
	stamp: number;
}

const empty: Entry = { item: null, ready: false, busy: false, error: '', stamp: 0 };
const context = Symbol('watchlist');
// One request-order clock. Page loads read it before fetching, outside the layout's context.
let clock = 0;
export function watchlistRevision() {
	return clock;
}

/** A cache for this authenticated app layout only; shared cards request each title once. */
export function createWatchlistState() {
	let owner: number | null | undefined;
	let generation = $state(0);
	let entries = $state<Record<string, Entry>>({});
	const loads = new SvelteMap<string, Promise<void>>();
	function newBatch() {
		const account = generation;
		return createLookupBatch<WatchlistKind, WatchlistItem | null>(async (targets) => {
			if (account !== generation) return targets.map(() => null);
			const result = await lookupWatchlist(targets);
			return targets.map((target) => result[`${target.kind}s`][target.id]);
		});
	}
	let lookup = newBatch();
	const keyOf = (kind: WatchlistKind, id: number) => `${kind}:${id}`;

	function ensure(kind: WatchlistKind, id: number): Entry {
		const key = keyOf(kind, id);
		// Read the proxy back from state, including when creating the entry.
		entries[key] ??= { ...empty };
		return entries[key];
	}
	function commit(entry: Entry, item: WatchlistItem | null) {
		entry.item = item;
		entry.ready = true;
		entry.error = '';
		entry.stamp = ++clock;
	}
	/** Applies the server's answer unless the account or the title changed meanwhile. */
	async function read(kind: WatchlistKind, id: number, request = watchlistItem) {
		const entry = ensure(kind, id);
		const account = generation;
		const requestedAt = clock;
		entry.error = '';
		try {
			const item = await request(kind, id);
			if (account === generation && entry.stamp <= requestedAt) commit(entry, item);
		} catch (e) {
			if (account === generation && entry.stamp <= requestedAt) {
				entry.ready = false;
				entry.error = errorMessage(e);
			}
			throw e;
		}
	}
	/** One write per title at a time; a movie mark landing meanwhile means asking the server. */
	async function write(
		kind: WatchlistKind,
		id: number,
		request: () => Promise<WatchlistItem | null>
	) {
		const entry = ensure(kind, id);
		if (entry.busy) return;
		entry.busy = true;
		const account = generation;
		// Stamping at the start also discards reads that were requested before this write.
		const mine = (entry.stamp = ++clock);
		try {
			let item: WatchlistItem | null;
			try {
				item = await request();
			} catch (e) {
				// This write discarded any read in flight; don't leave a title that
				// never loaded stuck on "Loading" with nothing to retry.
				if (account === generation && !entry.ready && !entry.error) entry.error = errorMessage(e);
				throw e;
			}
			if (account !== generation) return;
			if (entry.stamp === mine) commit(entry, item);
			// The write succeeded; a failed re-read shows Retry on the title instead.
			else await read(kind, id).catch(() => {});
			return entry.item;
		} finally {
			entry.busy = false;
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
			lookup = newBatch();
			entries = {};
			loads.clear();
		},
		entry(kind: WatchlistKind, id: number): Readonly<Entry> {
			return entries[keyOf(kind, id)] ?? empty;
		},
		/** Whether the title left the list after a page requested at `requestedAt`. */
		removedSince(item: WatchlistItem, requestedAt: number) {
			const entry = entries[keyOf(item.kind, item.tmdb_id)];
			return !!entry && entry.ready && entry.item === null && entry.stamp > requestedAt;
		},
		load(kind: WatchlistKind, id: number, retry = false): Promise<void> {
			const key = keyOf(kind, id);
			const current = loads.get(key);
			if (current) return current;
			if (ensure(kind, id).ready && !retry) return Promise.resolve();
			const request = read(kind, id, lookup)
				.catch(() => {})
				.finally(() => {
					if (loads.get(key) === request) loads.delete(key);
				});
			loads.set(key, request);
			return request;
		},
		seed(items: WatchlistItem[], requestedAt = clock) {
			for (const item of items) {
				const entry = entries[keyOf(item.kind, item.tmdb_id)];
				if (!entry || entry.stamp <= requestedAt) commit(ensure(item.kind, item.tmdb_id), item);
			}
		},
		async save(kind: WatchlistKind, id: number, changes: { notes?: string; rank?: number } = {}) {
			const entry = ensure(kind, id);
			if (entry.busy) return;
			// Repeated Add actions cannot rewrite a confirmed saved entry.
			if (entry.ready && entry.item && changes.notes === undefined && changes.rank === undefined)
				return entry.item;
			return write(kind, id, () => saveWatchlistItem(kind, id, changes));
		},
		async remove(kind: WatchlistKind, id: number) {
			await write(kind, id, async () => {
				await removeWatchlistItem(kind, id);
				return null;
			});
		},
		/**
		 * MarkMovie removes membership atomically, even when its watch merges.
		 * Callers pass the clock read before sending the mark: if the title
		 * changed while it was in flight, only the server knows which won.
		 */
		movieMarked(id: number, account = generation, requestedAt = clock) {
			if (account !== generation) return;
			const entry = ensure('movie', id);
			if (entry.stamp <= requestedAt) {
				commit(entry, null);
				return;
			}
			// A write in flight sees the new stamp and re-reads when it finishes.
			entry.stamp = ++clock;
			if (!entry.busy) void read('movie', id).catch(() => {});
		}
	};
}

export function provideWatchlist() {
	return setContext(context, createWatchlistState());
}

export function useWatchlist(): ReturnType<typeof createWatchlistState> {
	return getContext(context) ?? createWatchlistState();
}
