// Personal ratings are whole numbers from 1 to 10, shown as a line of ten
// stars (DESIGN.md, Ratings). Each score has a word, after Trakt's scale.

export const ratingWords = [
	'Awful',
	'Terrible',
	'Bad',
	'Poor',
	'Meh',
	'Fair',
	'Good',
	'Great',
	'Superb',
	'Masterpiece'
] as const;

/** The scores, 1 to 10. */
export const ratingValues = Array.from({ length: 10 }, (_, i) => i + 1);

/** Whether n is a score on the scale (a whole number from 1 to 10). */
export function isRatingValue(n: number): boolean {
	return Number.isInteger(n) && n >= 1 && n <= 10;
}

/** The word for a score ("Great" for 8); "" off the scale. */
export function ratingWord(value: number): string {
	return isRatingValue(value) ? ratingWords[value - 1] : '';
}

/** What a screen reader hears for a score: "8 out of 10, Great". */
export function ratingSpoken(value: number): string {
	return `${value} out of 10, ${ratingWord(value)}`;
}
