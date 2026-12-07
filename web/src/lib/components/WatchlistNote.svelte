<script lang="ts">
	import type { WatchlistItem } from '#lib/api/types.js';
	import { errorMessage } from '#lib/errors.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import Button from './Button.svelte';
	import MenuPopover from './MenuPopover.svelte';
	import Notice from './Notice.svelte';

	interface Props {
		item: WatchlistItem;
		/** Where it opens, and where focus goes back to; or `button` for its own trigger. */
		anchor?: HTMLElement | undefined;
		/** Its own full-width "Add note" / "Edit note" button (the card actions dialog). */
		button?: boolean;
		/** The saved entry, so the page can show the new note. */
		onsaved?: (item: WatchlistItem) => void;
	}

	let { item, anchor, button = false, onsaved }: Props = $props();
	const id = $props.id();
	let trigger = $state<HTMLButtonElement>();
	const watchlist = useWatchlist();
	const entry = $derived(watchlist.entry(item.kind, item.tmdb_id));
	let menu = $state<MenuPopover>();
	let notes = $state('');
	let problem = $state('');

	/** Opens it (from a menu row, which has closed by then). */
	export function show() {
		const element = menu?.element();
		if (element && !element.matches(':popover-open')) element.showPopover();
	}

	function opened(value: boolean) {
		if (!value) return;
		notes = item.notes;
		problem = '';
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (entry.busy) return;
		if (new TextEncoder().encode(notes).length > 2000) {
			problem = 'Your note is too long. Shorten it and try again.';
			return;
		}
		problem = '';
		const cleared = notes.trim() === '' && item.notes !== '';
		try {
			const saved = await watchlist.save(item.kind, item.tmdb_id, { notes });
			if (!saved) return;
			menu?.close();
			toast.success(
				cleared ? `Removed your note on ${item.title}.` : `Saved your note on ${item.title}.`
			);
			onsaved?.(saved);
		} catch (e) {
			problem = errorMessage(e);
		}
	}
</script>

<!-- The note on a watchlist entry: private, up to 2,000 bytes (the server's limit). -->
{#if button}
	<button
		bind:this={trigger}
		type="button"
		popovertarget="{id}-note"
		aria-haspopup="dialog"
		class="inline-flex h-10 w-full items-center gap-2.5 rounded-md border border-line px-4 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised"
	>
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			class="size-4 shrink-0"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"
			><path d="M10.5 2.75l2.75 2.75L6 12.75H3.25V10z M9 4.25l2.75 2.75" /></svg
		>
		{item.notes ? 'Edit note' : 'Add note'}
	</button>
{/if}
<MenuPopover
	bind:this={menu}
	id="{id}-note"
	title="Note"
	anchor={button ? trigger : anchor}
	onchange={opened}
	class="w-80"
>
	<form onsubmit={save} class="flex flex-col gap-3 p-3">
		<div class="flex flex-col gap-1.5">
			<label for="{id}-text" class="text-sm font-medium text-ink"
				>Your note on <span class="font-semibold">{item.title}</span></label
			>
			<textarea
				id="{id}-text"
				bind:value={notes}
				rows="4"
				maxlength="2000"
				aria-describedby="{id}-hint"
				class="min-h-24 w-full resize-y rounded-md border border-line-strong bg-field px-3 py-2 text-base text-ink focus-visible:border-focus sm:text-sm"
			></textarea>
			<p id="{id}-hint" class="text-xs text-muted">
				Just for you. It shows under the poster on your watchlist; leave it empty to remove it.
			</p>
		</div>
		<Notice tone="error" message={problem} />
		<div class="flex gap-2">
			<Button type="submit" busy={entry.busy}>Save note</Button>
			<Button variant="quiet" class="h-10" disabled={entry.busy} onclick={() => menu?.close()}
				>Cancel</Button
			>
		</div>
	</form>
</MenuPopover>
