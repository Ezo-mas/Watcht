<script lang="ts">
	import type { WatchlistItem } from '#lib/api/types.js';
	import { errorMessage } from '#lib/errors.js';
	import { stripSquare } from '#lib/strip.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import Button from './Button.svelte';
	import Field from './Field.svelte';
	import MenuPopover from './MenuPopover.svelte';
	import Notice from './Notice.svelte';

	let {
		item,
		onsaved,
		compact = true
	}: { item: WatchlistItem; onsaved: () => Promise<void>; compact?: boolean } = $props();
	const watchlist = useWatchlist();
	const entry = $derived(watchlist.entry(item.kind, item.tmdb_id));
	const id = $props.id();
	let trigger = $state<HTMLButtonElement>();
	let menu = $state<MenuPopover>();
	let open = $state(false);
	let notes = $state('');
	let rank = $state('');
	let problem = $state('');

	function opened(value: boolean) {
		if (!value) return;
		notes = item.notes;
		rank = String(item.rank);
		problem = '';
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (entry.busy) return;
		const position = Number(rank);
		if (!/^\d+$/.test(rank) || !Number.isSafeInteger(position) || position < 0) {
			problem = 'Choose a whole-number position, zero or higher.';
			return;
		}
		if (new TextEncoder().encode(notes).length > 2000) {
			problem = 'Your note is too long. Shorten it and try again.';
			return;
		}
		problem = '';
		try {
			const saved = await watchlist.save(item.kind, item.tmdb_id, { notes, rank: position });
			if (!saved) return;
			menu?.close();
			toast.success(`Saved your note and order for ${item.title}.`);
		} catch (e) {
			problem = errorMessage(e);
			return;
		}
		await onsaved();
	}
</script>

<button
	bind:this={trigger}
	type="button"
	popovertarget="{id}-edit"
	aria-haspopup="dialog"
	aria-expanded={open}
	aria-label="Edit note and order for {item.title}"
	title="Edit note and order"
	class={compact
		? [stripSquare, 'text-on-screen-muted hover:text-on-screen']
		: 'inline-flex h-10 w-full items-center gap-2.5 rounded-md border border-line px-4 text-sm font-medium text-ink hover:bg-raised'}
>
	<svg aria-hidden="true" viewBox="0 0 16 16" class="size-4" fill="currentColor">
		<circle cx="3" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle
			cx="13"
			cy="8"
			r="1.25"
		/>
	</svg>
	{#if !compact}Edit note and order{/if}
</button>
<MenuPopover
	bind:this={menu}
	id="{id}-edit"
	title="Note and order"
	anchor={trigger}
	bind:open
	onchange={opened}
>
	<form onsubmit={save} class="flex flex-col gap-3 p-3">
		<p class="text-sm font-semibold text-ink">{item.title}</p>
		<div class="flex flex-col gap-1.5">
			<label for="{id}-notes" class="text-sm font-medium text-ink">Your note</label>
			<textarea
				id="{id}-notes"
				bind:value={notes}
				rows="3"
				maxlength="2000"
				aria-describedby="{id}-notes-hint"
				class="min-h-20 w-full resize-y rounded-md border border-line-strong bg-field px-3 py-2 text-base text-ink focus-visible:border-focus sm:text-sm"
			></textarea>
			<p id="{id}-notes-hint" class="text-xs text-muted">Optional, just for you.</p>
		</div>
		<Field
			label="Position"
			type="text"
			inputmode="numeric"
			pattern="[0-9]+"
			bind:value={rank}
			hint="Lower numbers appear first. Equal positions keep their original order."
		/>
		<Notice tone="error" message={problem} />
		<div class="flex gap-2">
			<Button type="submit" busy={entry.busy}>Save</Button>
			<Button variant="quiet" disabled={entry.busy} onclick={() => menu?.close()}>Cancel</Button>
		</div>
	</form>
</MenuPopover>
