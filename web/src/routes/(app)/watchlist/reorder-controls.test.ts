import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import ReorderControls from './ReorderControls.svelte';

const props = (reordering: boolean) => ({
	reordering,
	canReorder: true,
	preparing: false,
	ontoggle: () => {},
	onfinish: () => {}
});

describe('the watchlist Reorder controls', () => {
	it('shows a green check to finish while reordering', () => {
		const html = render(ReorderControls, { props: props(true) }).body;
		const done = html.match(/<button[^>]*data-reorder-done[^>]*>/)?.[0] ?? '';
		expect(done).toContain('aria-label="Done reordering"');
		expect(done).toContain('bg-watched');
		expect(done).toContain('text-surface');
		expect(html).toContain('aria-pressed="true"');
	});

	it('has no finish button when Reorder is off', () => {
		const html = render(ReorderControls, { props: props(false) }).body;
		expect(html).not.toContain('data-reorder-done');
		expect(html).toContain('aria-pressed="false"');
	});
});
