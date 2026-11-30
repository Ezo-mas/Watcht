import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import WatchlistButton from './WatchlistButton.svelte';

const fake = vi.hoisted(() => ({
	entry: { item: { id: 1 }, ready: true, busy: false, error: '', version: 1, revision: 1 },
	load: vi.fn(),
	save: vi.fn(),
	remove: vi.fn()
}));

vi.mock('../watchlist.svelte', () => ({
	useWatchlist: () => ({
		entry: () => fake.entry,
		load: fake.load,
		save: fake.save,
		remove: fake.remove,
		generation: 1
	})
}));

const props = { kind: 'movie' as const, tmdbId: 603, title: 'The Matrix' };
const firstButton = (html: string) => html.match(/<button[^>]*>/)?.[0] ?? '';

describe('saved watchlist controls', () => {
	beforeEach(() => vi.clearAllMocks());
	it.each([false, true])('keeps the saved shortcut inert (compact=%s)', (compact) => {
		const html = render(WatchlistButton, { props: { ...props, compact } }).body;
		const button = firstButton(html);
		expect(button).toContain('aria-disabled="true"');
		expect(button).toContain('aria-label="The Matrix is on your watchlist"');
		expect(button).not.toContain('popovertarget');
		expect(button).not.toContain('aria-haspopup');
		expect(button).not.toContain('cursor-wait');
		expect(html).not.toContain('Remove <strong');
	});
	it('permits confirmed removal only for the explicit chooser row', () => {
		const html = render(WatchlistButton, { props: { ...props, allowRemove: true } }).body;
		const button = firstButton(html);
		expect(button).toContain('aria-label="Remove The Matrix from watchlist"');
		expect(button).toContain('popovertarget=');
		expect(button).toContain('aria-haspopup="dialog"');
		expect(button).not.toContain('aria-disabled');
		expect(html).toContain('Remove <strong');
	});
});
