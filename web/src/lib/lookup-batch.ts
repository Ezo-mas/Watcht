/** Coalesces this tick's reads, keeping each request within the API's 100-title limit. */
export function createLookupBatch<K, V>(
	request: (targets: { kind: K; id: number }[]) => Promise<V[]>
) {
	let pending: {
		target: { kind: K; id: number };
		resolve: (value: V) => void;
		reject: (error: unknown) => void;
	}[] = [];
	return (kind: K, id: number): Promise<V> => {
		// The API refuses a whole request for one bad ID; fail only that title.
		if (!Number.isSafeInteger(id) || id <= 0)
			return Promise.reject(new Error(`Invalid TMDB ID: ${id}`));
		const result = new Promise<V>((resolve, reject) => {
			pending.push({ target: { kind, id }, resolve, reject });
		});
		if (pending.length === 1)
			queueMicrotask(() => {
				const queued = pending;
				pending = [];
				for (let start = 0; start < queued.length; start += 100) {
					const batch = queued.slice(start, start + 100);
					void request(batch.map((entry) => entry.target)).then(
						(values) => batch.forEach((entry, index) => entry.resolve(values[index])),
						(error) => batch.forEach((entry) => entry.reject(error))
					);
				}
			});
		return result;
	};
}
