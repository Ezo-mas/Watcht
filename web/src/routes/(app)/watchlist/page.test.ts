import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { WatchlistPage } from '#lib/api/types.js';
import { movesClock, sendMove } from '#lib/watchlist-moves.js';
import { load } from './+page';
import WatchlistToolbar from './WatchlistToolbar.svelte';

type LoadEvent = Parameters<typeof load>[0];

function event(fetchFn: typeof fetch): LoadEvent {
	return {
		url: new URL('http://watcht.test/watchlist?order=desc'),
		fetch: fetchFn,
		depends: () => {}
	} as unknown as LoadEvent;
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => (resolve = done));
	return { promise, resolve };
}

const page = (ids: number[]): WatchlistPage => ({
	items: ids.map((id) => ({ id }) as WatchlistPage['items'][number]),
	next_offset: null
});
const json = (body: unknown) =>
	new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
const flush = () => new Promise((done) => setTimeout(done, 0));

describe('watchlist page load and moves in your order', () => {
	it('waits for a move in flight before reading the list', async () => {
		const move = deferred<void>();
		const moving = sendMove(() => move.promise);
		const fetchFn = vi.fn(async () => json(page([2, 1])));
		const loading = load(event(fetchFn as unknown as typeof fetch));
		await flush();
		expect(fetchFn).not.toHaveBeenCalled();
		move.resolve();
		await moving;
		const data = (await loading) as { watchlist: WatchlistPage };
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(data.watchlist.items.map((i) => i.id)).toEqual([2, 1]);
	});

	it('reads again when a move starts while the list is being read', async () => {
		const first = deferred<Response>();
		const move = deferred<void>();
		const fetchFn = vi
			.fn<() => Promise<Response>>()
			.mockReturnValueOnce(first.promise)
			.mockResolvedValueOnce(json(page([1, 2])));
		const loading = load(event(fetchFn as unknown as typeof fetch));
		await flush();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const before = movesClock();
		const moving = sendMove(() => move.promise);
		// The read answers with the order from before the move.
		first.resolve(json(page([2, 1])));
		await flush();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		move.resolve();
		await moving;
		expect(movesClock()).toBe(before + 2);
		const data = (await loading) as { watchlist: WatchlistPage };
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(data.watchlist.items.map((i) => i.id)).toEqual([1, 2]);
	});
});

describe('watchlist toolbar', () => {
	const view = { sort: 'rank', order: 'asc' } as const;
	const buttons = (html: string) =>
		[...html.matchAll(/<button[^>]*>/g)]
			.map((m) => m[0])
			.filter((b) => b.includes('Sort:') || b.includes('Switch to'));

	it('disables the sort and its direction while Reorder loads the list', () => {
		const html = render(WatchlistToolbar, {
			props: { view, onview: () => {}, disabled: true }
		}).body;
		expect(buttons(html)).toHaveLength(2);
		for (const button of buttons(html)) expect(button).toMatch(/\sdisabled(=""|\s|>)/);
	});

	it('leaves them enabled otherwise', () => {
		const html = render(WatchlistToolbar, { props: { view, onview: () => {} } }).body;
		expect(buttons(html)).toHaveLength(2);
		for (const button of buttons(html)) expect(button).not.toMatch(/\sdisabled(=""|\s|>)/);
	});
});
