import type { RatingKind, RatingSort, RatingsQuery, SortOrder } from './api/types';
import { isRatingValue } from './rating-scale';

// The Ratings page's view (DESIGN.md, Ratings): filters, sort, and
// grouping, kept in the page's URL so reload and Back keep them. Defaults
// stay out of the URL: every kind and score, no text, date rated newest
// first, by month.

export type RatingsGroup = 'month' | 'merged';

export interface RatingsView extends RatingsQuery {
	/**
	 * Month headings by date rated, or one merged grid. Only date rated can
	 * be grouped; other sorts show the list merged and keep this for later.
	 */
	group: RatingsGroup;
}

/** The title filter's limit, the server's (and catalog search's). */
export const ratingsSearchMax = 100;

export const ratingKinds: { value: RatingKind; label: string }[] = [
	{ value: 'movie', label: 'Movies' },
	{ value: 'show', label: 'Shows' },
	{ value: 'episode', label: 'Episodes' }
];

export const ratingSorts: {
	value: RatingSort;
	label: string;
	/** The direction it starts in when picked. */
	first: SortOrder;
	/** What each direction means, as the direction button says it. */
	orders: Record<SortOrder, string>;
}[] = [
	{
		value: 'rated',
		label: 'Date rated',
		first: 'desc',
		orders: { asc: 'Oldest first', desc: 'Newest first' }
	},
	{
		value: 'value',
		label: 'Rating',
		first: 'desc',
		orders: { asc: 'Lowest first', desc: 'Highest first' }
	},
	{ value: 'title', label: 'Title', first: 'asc', orders: { asc: 'A to Z', desc: 'Z to A' } },
	{
		value: 'release',
		label: 'Release date',
		first: 'desc',
		orders: { asc: 'Oldest first', desc: 'Newest first' }
	}
];

export const defaultRatingsView: RatingsView = {
	kinds: [],
	values: [],
	q: '',
	sort: 'rated',
	order: 'desc',
	group: 'month'
};

function sortInfo(sort: RatingSort) {
	return ratingSorts.find((s) => s.value === sort) ?? ratingSorts[0];
}

/** The view a URL asks for; anything unknown or out of range is dropped. */
export function parseRatingsView(params: URLSearchParams): RatingsView {
	const asked = new Set(params.getAll('kind'));
	const kinds = ratingKinds.map((k) => k.value).filter((k) => asked.has(k));
	const values = [
		...new Set(
			params
				.getAll('value')
				.filter((v) => /^\d+$/.test(v))
				.map(Number)
				.filter(isRatingValue)
		)
	].sort((a, b) => b - a);
	const q = (params.get('q') ?? '').trim().slice(0, ratingsSearchMax);
	const sort = sortInfo((params.get('sort') ?? 'rated') as RatingSort);
	const order = params.get('order');
	return {
		kinds,
		values,
		q,
		sort: sort.value,
		order: order === 'asc' || order === 'desc' ? order : sort.first,
		group: params.get('group') === 'merged' ? 'merged' : 'month'
	};
}

/** The query string for a view, without "?" ("" for the default). */
export function ratingsViewQuery(view: RatingsView): string {
	const query = new URLSearchParams();
	const q = view.q.trim();
	if (q) query.set('q', q);
	for (const kind of ratingKinds)
		if (view.kinds.includes(kind.value)) query.append('kind', kind.value);
	for (const value of [...view.values].sort((a, b) => b - a)) query.append('value', String(value));
	if (view.sort !== 'rated') query.set('sort', view.sort);
	if (view.order !== sortInfo(view.sort).first) query.set('order', view.order);
	if (view.group === 'merged') query.set('group', 'merged');
	return query.toString();
}

/** The sort's name ("Date rated"). */
export function ratingSortLabel(sort: RatingSort): string {
	return sortInfo(sort).label;
}

/** What the direction means for this sort ("Newest first"). */
export function ratingOrderLabel(view: Pick<RatingsView, 'sort' | 'order'>): string {
	return sortInfo(view.sort).orders[view.order];
}

/** Picking a sort starts it in its natural direction. */
export function pickRatingSort(view: RatingsView, sort: RatingSort): RatingsView {
	return { ...view, sort, order: sortInfo(sort).first };
}

/** The other direction. */
export function flipRatingOrder(view: RatingsView): RatingsView {
	return { ...view, order: view.order === 'asc' ? 'desc' : 'asc' };
}

/** Adds the item to a multi-select filter, or takes it out. */
export function toggled<T>(list: T[], item: T): T[] {
	return list.includes(item) ? list.filter((i) => i !== item) : [...list, item];
}

/** Whether the list is shown under month headings: only by date rated. */
export function groupsByMonth(view: RatingsView): boolean {
	return view.sort === 'rated' && view.group === 'month';
}

/** Whether anything narrows the list (so an empty result is "no matches", not "no ratings"). */
export function isFiltered(view: RatingsView): boolean {
	return view.kinds.length > 0 || view.values.length > 0 || view.q.trim() !== '';
}

/** "1 rating", "31 ratings". */
export function ratingsCount(total: number): string {
	return `${total.toLocaleString('en')} ${total === 1 ? 'rating' : 'ratings'}`;
}

export interface MonthGroup<T> {
	/** YYYY-MM in the given zone. */
	key: string;
	/** "December 2026". */
	label: string;
	items: T[];
}

/**
 * Splits a list sorted by date rated into runs by month (in the browser's
 * time zone unless one is given), keeping its order. A card re-rated on
 * the page keeps its load-time date in `listed_at`, so it stays under its
 * month (and keeps focus) until the next load.
 */
export function byMonth<T extends { rated_at: string; listed_at?: string }>(
	items: T[],
	timeZone?: string,
	locale = 'en-GB'
): MonthGroup<T>[] {
	const keyFormat = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit'
	});
	const labelFormat = new Intl.DateTimeFormat(locale, { timeZone, year: 'numeric', month: 'long' });
	const groups: MonthGroup<T>[] = [];
	for (const item of items) {
		const date = new Date(item.listed_at ?? item.rated_at);
		const valid = !Number.isNaN(date.getTime());
		// Never drop a card: an unreadable date gets a heading of its own.
		const key = valid ? keyFormat.format(date).slice(0, 7) : '';
		const last = groups.at(-1);
		if (last?.key === key) last.items.push(item);
		else
			groups.push({ key, label: valid ? labelFormat.format(date) : 'Unknown date', items: [item] });
	}
	return groups;
}

/**
 * The title filter's timer: typed text goes into the view `delay` ms after
 * typing stops. It builds on the view as it is when it fires (`current`),
 * not as it was when typing started, so a filter changed meanwhile is kept.
 */
export function searchDebounce(
	current: () => RatingsView,
	apply: (view: RatingsView) => void,
	delay = 300
) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return {
		/** Typed text is waiting to go into the view. */
		get pending() {
			return timer !== undefined;
		},
		typed(text: string) {
			clearTimeout(timer);
			timer = setTimeout(() => {
				timer = undefined;
				const view = current();
				const q = text.trim().slice(0, ratingsSearchMax);
				if (q !== view.q) apply({ ...view, q });
			}, delay);
		},
		cancel() {
			clearTimeout(timer);
			timer = undefined;
		}
	};
}
