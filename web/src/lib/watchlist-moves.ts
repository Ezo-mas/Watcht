// Moves in your order (PUT /watchlist/order) against reads of the list.
// A list read that overlaps a move may come back in the order from before
// it, and would put that order back on the page after the move saved. The
// clock ticks when a move starts and when it ends, so a read can tell: it
// starts once no move is in flight and is redone if the clock moved.

let clock = 0;
let inFlight = 0;
let waiters: (() => void)[] = [];

/** Sends a move, ticking the clock before and after it. */
export async function sendMove<T>(send: () => Promise<T>): Promise<T> {
	clock++;
	inFlight++;
	try {
		return await send();
	} finally {
		clock++;
		inFlight--;
		if (inFlight === 0) {
			const ready = waiters;
			waiters = [];
			for (const wake of ready) wake();
		}
	}
}

/** The clock now. */
export function movesClock(): number {
	return clock;
}

/** Resolves with the clock once no move is in flight. */
export async function movesSettled(): Promise<number> {
	while (inFlight > 0) await new Promise<void>((wake) => waiters.push(wake));
	return clock;
}

/**
 * Reads the list once no move overlaps the read: it waits for moves in
 * flight, and reads again if one started or ended meanwhile.
 */
export async function readBetweenMoves<T>(read: () => Promise<T>): Promise<T> {
	for (;;) {
		const at = await movesSettled();
		const result = await read();
		if (movesClock() === at) return result;
	}
}
