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
	it('shows one green Done button with a checkmark while reordering', () => {
		const html = render(ReorderControls, { props: props(true) }).body;
		expect(html.match(/<button\b/g)).toHaveLength(1);
		expect(html).toMatch(/Done(<!--[^>]*-->)*\s*<\/button>/);
		expect(html).toContain('aria-label="Done reordering"');
		expect(html).toContain('border-on-watched-part');
		expect(html).toContain('bg-watched-part');
		expect(html).toContain('text-on-watched-part');
		expect(html.match(/<svg\b/g)).toHaveLength(1);
		expect(html).toContain('<svg aria-hidden="true"');
		expect(html).toContain('d="m3 8 3 3 7-7"');
	});

	it('shows only the Reorder button before it starts', () => {
		const html = render(ReorderControls, { props: props(false) }).body;
		expect(html.match(/<button\b/g)).toHaveLength(1);
		expect(html).toMatch(/Reorder(<!--[^>]*-->)*\s*<\/button>/);
		expect(html).not.toMatch(/Done\s*<\/button>/);
		expect(html).toContain('d="M8 1.75v12.5');
	});

	it('describes why Reorder is unavailable in other sort orders', () => {
		const html = render(ReorderControls, {
			props: { ...props(false), canReorder: false }
		}).body;
		expect(html).toContain('aria-disabled="true"');
		expect(html).toContain('aria-describedby=');
		expect(html).toContain('Sort by your order to reorder.');
	});

	it('keeps Reorder disabled with a spinner while the rest of the list loads', () => {
		const html = render(ReorderControls, {
			props: { ...props(false), preparing: true }
		}).body;
		expect(html).toContain('aria-disabled="true"');
		expect(html).toContain('aria-busy="true"');
		expect(html).toContain('animate-spin');
		expect(html).toMatch(/Reorder(<!--[^>]*-->)*\s*<\/button>/);
	});
});
