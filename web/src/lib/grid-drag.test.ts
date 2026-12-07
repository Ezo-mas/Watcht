import { describe, expect, it } from 'vitest';
import { cardAt } from './grid-drag';

// Two cards side by side with a 16 px gap, then one under the first.
const cards = [
	{ id: 1, left: 0, top: 0, width: 100, height: 150 },
	{ id: 2, left: 116, top: 0, width: 100, height: 150 },
	{ id: 3, left: 0, top: 174, width: 100, height: 150 }
];

describe('grid drag hit testing', () => {
	it('finds the card under the pointer from layout boxes', () => {
		expect(cardAt(cards, 50, 75)).toBe(1);
		expect(cardAt(cards, 150, 10)).toBe(2);
		expect(cardAt(cards, 99, 200)).toBe(3);
	});
	it('picks nothing over a gap, so the order holds still there', () => {
		expect(cardAt(cards, 108, 75)).toBe(-1);
		expect(cardAt(cards, 50, 160)).toBe(-1);
	});
});
