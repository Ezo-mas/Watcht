import { describe, expect, it, vi } from 'vitest';
import { lookupRatings, ratingsListQuery, ratingsPage } from './ratings';
import type { RatingsQuery } from './types';

const all: RatingsQuery = { kinds: [], values: [], q: '', sort: 'rated', order: 'desc' };

it('sends repeated TMDB IDs by kind to the ratings lookup', async () => {
	const result = {
		movies: { 603: null, 604: null },
		shows: { 1396: null },
		episodes: { 100: null }
	};
	const request = vi.fn(async () => Response.json(result));
	expect(
		await lookupRatings(
			[
				{ kind: 'movie', id: 603 },
				{ kind: 'movie', id: 604 },
				{ kind: 'show', id: 1396 },
				{ kind: 'episode', id: 100 }
			],
			request
		)
	).toEqual(result);
	expect(request).toHaveBeenCalledExactlyOnceWith(
		'/api/v1/ratings/lookup?movie=603&movie=604&show=1396&episode=100',
		expect.objectContaining({ method: 'GET' })
	);
});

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
