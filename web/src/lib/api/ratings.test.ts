import { describe, expect, it, vi } from 'vitest';
import { ratingsListQuery, ratingsPage } from './ratings';
import type { RatingsQuery } from './types';

const all: RatingsQuery = { kinds: [], values: [], q: '', sort: 'rated', order: 'desc' };

describe('ratings list query', () => {
	it('always sends the sort and its direction, and the page', () => {
		expect(ratingsListQuery(all)).toBe('sort=rated&order=desc&limit=50&offset=0');
		expect(ratingsListQuery({ ...all, sort: 'title', order: 'asc' }, 50, 25)).toBe(
			'sort=title&order=asc&limit=25&offset=50'
		);
	});

	it('repeats kind and value, and trims the title text (left out when empty)', () => {
		const query = new URLSearchParams(
			ratingsListQuery({ ...all, kinds: ['movie', 'episode'], values: [10, 8], q: '  bad ' })
		);
		expect(query.getAll('kind')).toEqual(['movie', 'episode']);
		expect(query.getAll('value')).toEqual(['10', '8']);
		expect(query.get('q')).toBe('bad');
		expect(ratingsListQuery({ ...all, q: '   ' })).not.toContain('q=');
	});

	it('encodes the title text', () => {
		expect(ratingsListQuery({ ...all, q: 'Tom & Jerry' })).toContain('q=Tom+%26+Jerry');
	});

	it('requests GET /api/v1/ratings with the query', async () => {
		const request = vi.fn(
			async () =>
				new Response(JSON.stringify({ items: [], next_offset: null, total: 0 }), { status: 200 })
		);
		const page = await ratingsPage({ ...all, kinds: ['show'] }, 0, 50, request);
		expect(page.total).toBe(0);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/ratings?kind=show&sort=rated&order=desc&limit=50&offset=0',
			expect.objectContaining({ method: 'GET' })
		);
	});
});
