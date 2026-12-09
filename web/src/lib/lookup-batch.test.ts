import { describe, expect, it, vi } from 'vitest';
import { createLookupBatch } from './lookup-batch';

describe('createLookupBatch', () => {
	it('sends one request per tick, in chunks of 100', async () => {
		const request = vi.fn(async (targets: { kind: string; id: number }[]) =>
			targets.map((t) => t.id * 2)
		);
		const lookup = createLookupBatch(request);
		const answers = await Promise.all(
			Array.from({ length: 150 }, (_, i) => lookup('movie', i + 1))
		);
		expect(request).toHaveBeenCalledTimes(2);
		expect(request.mock.calls[0][0]).toHaveLength(100);
		expect(request.mock.calls[1][0]).toHaveLength(50);
		expect(answers[149]).toBe(300);
	});

	it('fails a bad ID on its own without sending it', async () => {
		const request = vi.fn(async (targets: { kind: string; id: number }[]) =>
			targets.map(() => 'ok')
		);
		const lookup = createLookupBatch(request);
		const [bad, good] = await Promise.allSettled([lookup('movie', 0), lookup('movie', 603)]);
		expect(bad.status).toBe('rejected');
		expect(good).toEqual({ status: 'fulfilled', value: 'ok' });
		expect(request).toHaveBeenCalledExactlyOnceWith([{ kind: 'movie', id: 603 }]);
	});
});
