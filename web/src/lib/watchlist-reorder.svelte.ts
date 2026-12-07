// The watchlist page's list: loading more, and Reorder (DESIGN.md,
// Watchlist). Reordering is only in your order. It loads the rest of the
// list first, so every move is between known neighbours and the order can
// be kept here after a move instead of reloading pages.
//
// The page owns `items` and `offset` (they reset with each load) and
// passes them in through a host. Every request remembers which load it
// started under (a stamp): a new view or a reload replaces the list, and a
// late answer for the old one must not change the new one.

import { moveWatchlistItem, watchlistPage } from './api/watchlist';
import type { WatchlistItem, WatchlistPage, WatchlistView } from './api/types';
import { errorMessage } from './errors';
import { toast } from './toast.svelte';
import { watchlistRevision } from './watchlist.svelte';
import { sendMove } from './watchlist-moves';
import { moveItem, moveTarget, restoreOrder, sameOrder } from './watchlist-view';

export interface OrderHost {
	items: WatchlistItem[];
	offset: number | null;
	/** The page the current load returned: a new object for every load (a new view, a reload). */
	readonly loaded: WatchlistPage;
	readonly view: WatchlistView;
	/** The signed-in account's generation (`useWatchlist().generation`). */
	readonly generation: number;
	seed(items: WatchlistItem[], requestedAt: number): void;
	/** Puts focus back on a title's handle after its card moved in the DOM. */
	focusHandle(id: number): Promise<void>;
}

/** Which list a request or a move belongs to. */
export interface ListStamp {
	loaded: WatchlistPage;
	generation: number;
}

/** A title picked up with the keyboard, and the order before it moved. */
export interface Grab {
	id: number;
	original: WatchlistItem[];
	stamp: ListStamp;
}

/**
 * The live region's next text. It reads only a change, so the same words
 * again get a zero-width space added (or taken off) to be read again.
 */
export function nextAnnouncement(previous: string, text: string): string {
	return previous === text ? `${text}\u200b` : text;
}

/** Where a handle key moves a title at `at`, or null for other keys. */
export function keyTarget(key: string, at: number, length: number): number | null {
	switch (key) {
		case 'ArrowUp':
		case 'ArrowLeft':
			return at - 1;
		case 'ArrowDown':
		case 'ArrowRight':
			return at + 1;
		case 'Home':
			return 0;
		case 'End':
			return length - 1;
		default:
			return null;
	}
}

type HandleKey = Pick<KeyboardEvent, 'key' | 'preventDefault' | 'stopPropagation'>;

export class WatchlistOrder {
	/** Load more is running. */
	busy = $state(false);
	problem = $state('');
	reordering = $state(false);
	/** Reorder is loading the rest of the list. */
	preparing = $state(false);
	/** A move is being saved. */
	saving = $state(false);
	grabbed = $state<Grab | null>(null);
	announcement = $state('');
	#host: OrderHost;
	/** Bumped when a title leaves the list here; a page requested before that is dropped. */
	#version = 0;

	constructor(host: OrderHost) {
		this.#host = host;
	}

	get canReorder(): boolean {
		return this.#host.view.sort === 'rank';
	}

	stamp(): ListStamp {
		return { loaded: this.#host.loaded, generation: this.#host.generation };
	}

	/** Whether the page still shows the list the stamp was taken from. */
	current(stamp: ListStamp): boolean {
		return stamp.loaded === this.#host.loaded && stamp.generation === this.#host.generation;
	}

	announce(text: string) {
		this.announcement = nextAnnouncement(this.announcement, text);
	}

	position(id: number): string {
		const items = this.#host.items;
		return `${items.findIndex((i) => i.id === id) + 1} of ${items.length}`;
	}

	/** A title left the list here (the page has already taken it out). */
	listChanged() {
		this.#version++;
	}

	/** A new load (a view or a reload) ends reordering. */
	reset() {
		this.reordering = false;
		this.grabbed = null;
	}

	/** The next page in the current view; null when the list changed meanwhile. */
	async fetchPage(limit: number): Promise<WatchlistItem[] | null> {
		const host = this.#host;
		if (host.offset === null) return [];
		const started = this.#version;
		const stamp = this.stamp();
		const requestedAt = watchlistRevision();
		const next = await watchlistPage(host.offset, limit, undefined, host.view);
		// A removal, a new view or reload, or another account meanwhile.
		if (started !== this.#version || !this.current(stamp)) return null;
		// A throwaway lookup, never read reactively.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const seen = new Set(host.items.map((item) => item.id));
		const fresh = next.items.filter((item) => !seen.has(item.id));
		host.seed(fresh, requestedAt);
		host.items = [...host.items, ...fresh];
		host.offset = next.next_offset;
		return fresh;
	}

	/** Load more: the titles it added, or null. */
	async more(): Promise<WatchlistItem[] | null> {
		if (this.#host.offset === null || this.busy) return null;
		const stamp = this.stamp();
		this.busy = true;
		this.problem = '';
		try {
			return await this.fetchPage(50);
		} catch (e) {
			if (this.current(stamp)) this.problem = errorMessage(e);
			return null;
		} finally {
			this.busy = false;
		}
	}

	/**
	 * Done reordering (the green check): a title picked up with the keyboard
	 * is dropped where it is (saving that move), then Reorder turns off.
	 * Every earlier move was saved as it was dropped.
	 */
	async finishReorder() {
		if (!this.reordering) return;
		await this.finishGrab(true);
		this.reordering = false;
		this.announce('Reorder done.');
	}

	async toggleReorder() {
		if (!this.canReorder || this.preparing) return;
		if (this.reordering) {
			await this.finishGrab(true);
			this.reordering = false;
			this.announce('Reorder off.');
			return;
		}
		const host = this.#host;
		const stamp = this.stamp();
		if (host.offset !== null) {
			this.preparing = true;
			this.problem = '';
			try {
				while (host.offset !== null && this.current(stamp)) await this.fetchPage(100);
			} catch (e) {
				if (this.current(stamp))
					this.problem = `Couldn't load the whole list to reorder it. ${errorMessage(e)}`;
				return;
			} finally {
				this.preparing = false;
			}
		}
		// Another view, a reload, or another account meanwhile: not this list.
		if (!this.current(stamp) || !this.canReorder) return;
		this.reordering = true;
		this.announce(
			`Reorder on, ${host.items.length} titles. Focus a handle and use the arrow keys.`
		);
	}

	/** Back to the order before the move, without titles removed since. */
	#restore(original: WatchlistItem[]) {
		this.#host.items = restoreOrder(original, this.#host.items);
	}

	/**
	 * One request for one move; on failure the order goes back and a toast
	 * says why. Nothing is saved or put back if the list was replaced (a new
	 * view or a reload) since the move started.
	 */
	async save(id: number, original: WatchlistItem[], stamp: ListStamp = this.stamp()) {
		if (!this.current(stamp)) return;
		const host = this.#host;
		const at = host.items.findIndex((i) => i.id === id);
		if (at < 0) return;
		const moved = host.items[at];
		if (sameOrder(restoreOrder(original, host.items), host.items)) {
			this.announce(`${moved.title} stays at position ${this.position(id)}.`);
			return;
		}
		const before = moveTarget(host.items, at, host.view.order === 'desc');
		this.saving = true;
		try {
			await sendMove(() => moveWatchlistItem(moved, before));
			if (this.current(stamp))
				this.announce(`Moved ${moved.title} to position ${this.position(id)}.`);
		} catch (e) {
			if (stamp.generation !== host.generation) return;
			if (!this.current(stamp)) {
				// The list on the page was loaded after the move failed: nothing to put back.
				toast.error(`Couldn't move ${moved.title}. ${errorMessage(e)}`);
				return;
			}
			this.#restore(original);
			toast.error(`Couldn't move ${moved.title}, so it's back where it was. ${errorMessage(e)}`);
		} finally {
			this.saving = false;
		}
	}

	/** A move cancelled (Escape, a lost pointer): the order goes back. */
	async cancelMove(id: number, original: WatchlistItem[], stamp: ListStamp, refocus = false) {
		if (!this.current(stamp)) return;
		this.#restore(original);
		const item = this.#host.items.find((i) => i.id === id);
		if (refocus) await this.#host.focusHandle(id);
		if (item)
			this.announce(`Move cancelled. ${item.title} is back at position ${this.position(id)}.`);
	}

	/** Drops (saving) or puts back the title picked up with the keyboard. */
	async finishGrab(commit: boolean) {
		const held = this.grabbed;
		if (!held) return;
		this.grabbed = null;
		if (commit) await this.save(held.id, held.original, held.stamp);
		else await this.cancelMove(held.id, held.original, held.stamp, true);
	}

	/**
	 * Whether a pointer drag on a handle may start. A keyboard pick-up is
	 * dropped first, as moving focus away would; if that saves a move, this
	 * drag waits for the next press.
	 */
	beginPointer(): boolean {
		if (this.grabbed) void this.finishGrab(true);
		return this.reordering && !this.saving;
	}

	// The handle's keys: arrows move it one place (Home and End to the
	// ends), Enter or Space drops it (saving), Escape puts it back. Moving
	// focus away also drops it.
	async handleKey(event: HandleKey, item: WatchlistItem) {
		const host = this.#host;
		switch (event.key) {
			case 'Enter':
			case ' ':
				event.preventDefault();
				if (this.saving) return;
				if (this.grabbed?.id === item.id) {
					await this.finishGrab(true);
					return;
				}
				await this.finishGrab(true);
				if (!this.reordering || !host.items.some((i) => i.id === item.id)) return;
				this.grabbed = { id: item.id, original: host.items, stamp: this.stamp() };
				this.announce(
					`${item.title} picked up, position ${this.position(item.id)}. Arrow keys move it, Enter drops it, Escape cancels.`
				);
				return;
			case 'Escape':
				if (this.grabbed?.id !== item.id) return;
				event.preventDefault();
				event.stopPropagation();
				await this.finishGrab(false);
				return;
		}
		if (keyTarget(event.key, 0, 0) === null) return;
		event.preventDefault();
		if (this.saving) return;
		if (this.grabbed && this.grabbed.id !== item.id) await this.finishGrab(true);
		// Where it is now: saving the other title waited, and the list may have changed.
		const at = host.items.findIndex((i) => i.id === item.id);
		if (!this.reordering || this.saving || at < 0) return;
		this.grabbed ??= { id: item.id, original: host.items, stamp: this.stamp() };
		const last = host.items.length - 1;
		const to = Math.max(0, Math.min(keyTarget(event.key, at, host.items.length) ?? at, last));
		if (to === at) return;
		host.items = moveItem(host.items, at, to);
		await host.focusHandle(item.id);
		this.announce(
			`${item.title}, position ${this.position(item.id)}. Enter drops it, Escape cancels.`
		);
	}
}
