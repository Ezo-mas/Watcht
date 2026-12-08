import type {
	SortOrder,
	WatchlistItem,
	WatchlistPage,
	WatchlistSort,
	WatchlistView
} from './api/types';

/** A late list response cannot restore a title removed while that request was running. */
export function reconcileWatchlistPage(
	page: WatchlistPage,
	removed: (item: WatchlistItem) => boolean
): WatchlistPage {
	const items = page.items.filter((item) => !removed(item));
	const difference = page.items.length - items.length;
	return {
		items,
		next_offset: page.next_offset === null ? null : Math.max(0, page.next_offset - difference)
	};
}

// The watchlist's sort (DESIGN.md, Watchlist): kept in the page's URL
// (?sort=added&order=asc) so reloading or coming back keeps it. Defaults
// stay out of the URL: your order, and each sort's natural direction.

export const watchlistSorts: {
	value: WatchlistSort;
	label: string;
	/** The direction it starts in when picked. */
	first: SortOrder;
	/** What each direction means, as the direction button says it. */
	orders: Record<SortOrder, string>;
}[] = [
	{
		value: 'rank',
		label: 'Your order',
		first: 'asc',
		orders: { asc: 'First to last', desc: 'Last to first' }
	},
	{
		value: 'added',
		label: 'Date added',
		first: 'desc',
		orders: { asc: 'Oldest first', desc: 'Newest first' }
	},
	{
		value: 'release',
		label: 'Release date',
		first: 'desc',
		orders: { asc: 'Oldest first', desc: 'Newest first' }
	},
	{ value: 'title', label: 'Title', first: 'asc', orders: { asc: 'A to Z', desc: 'Z to A' } },
	{
		value: 'score',
		label: 'TMDB score',
		first: 'desc',
		orders: { asc: 'Lowest first', desc: 'Highest first' }
	}
];

function sortInfo(sort: WatchlistSort) {
	return watchlistSorts.find((s) => s.value === sort) ?? watchlistSorts[0];
}

/** The view a URL asks for; anything unknown falls back to the defaults. */
export function parseWatchlistView(params: URLSearchParams): WatchlistView {
	const sort = sortInfo((params.get('sort') ?? 'rank') as WatchlistSort);
	const order = params.get('order');
	return { sort: sort.value, order: order === 'asc' || order === 'desc' ? order : sort.first };
}

/** The query string for a view, without "?" ("" for the default, else "sort=…"). */
export function watchlistViewQuery(view: WatchlistView): string {
	const query = new URLSearchParams();
	if (view.sort !== 'rank') query.set('sort', view.sort);
	if (view.order !== sortInfo(view.sort).first) query.set('order', view.order);
	return query.toString();
}

/** The sort's name ("Date added"). */
export function sortLabel(sort: WatchlistSort): string {
	return sortInfo(sort).label;
}

/** What the direction means for this sort ("Newest first"). */
export function orderLabel(view: WatchlistView): string {
	return sortInfo(view.sort).orders[view.order];
}

/** Picking a sort starts it in its natural direction. */
export function pickSort(sort: WatchlistSort): WatchlistView {
	return { sort, order: sortInfo(sort).first };
}

/** The other direction. */
export function flipOrder(view: WatchlistView): WatchlistView {
	return { sort: view.sort, order: view.order === 'asc' ? 'desc' : 'asc' };
}

/** The list button's summary: "On 2 lists" with their names, or "Not on any list". */
export function listSummary(names: string[]): { heading: string; count: number } {
	const count = names.length;
	return {
		heading: count === 0 ? 'Not on any list' : `On ${count} ${count === 1 ? 'list' : 'lists'}`,
		count
	};
}

/** A copy with the item at `from` moved to `to` (indexes clamped to the list). */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
	const next = [...items];
	if (from < 0 || from >= next.length) return next;
	const [moving] = next.splice(from, 1);
	next.splice(Math.max(0, Math.min(to, next.length)), 0, moving);
	return next;
}

/**
 * What PUT /watchlist/order needs after a move: the title the moved one
 * now comes before in your order, or null for the end. `items` is the
 * whole list as shown after the move, `at` the moved title's place. Shown
 * last to first (descending), the next in your order is the one shown
 * before it.
 */
export function moveTarget<T>(items: T[], at: number, descending: boolean): T | null {
	return (descending ? items[at - 1] : items[at + 1]) ?? null;
}

/** Whether two lists hold the same items in the same order. */
export function sameOrder<T extends { id: number }>(a: T[], b: T[]): boolean {
	return a.length === b.length && a.every((item, i) => item.id === b[i].id);
}

/**
 * A failed move puts the order back as it was before it, without
 * bringing back titles removed from the list meanwhile.
 */
export function restoreOrder<T extends { id: number }>(original: T[], current: T[]): T[] {
	const present = new Set(current.map((item) => item.id));
	return original.filter((item) => present.has(item.id));
}
