<script lang="ts">
	import { tick } from 'svelte';
	import type { WatchlistItem } from '#lib/api/types.js';
	import { errorMessage } from '#lib/errors.js';
	import { stripSquare } from '#lib/strip.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import InlineConfirm from './InlineConfirm.svelte';
	import MenuPopover, { menuIcon, menuItem, trashIcon } from './MenuPopover.svelte';
	import Tooltip from './Tooltip.svelte';
	import WatchlistNote from './WatchlistNote.svelte';

	interface Props {
		item: WatchlistItem;
		onsaved?: (item: WatchlistItem) => void;
		onremoved?: () => void;
	}

	let { item, onsaved, onremoved }: Props = $props();
	const watchlist = useWatchlist();
	const entry = $derived(watchlist.entry(item.kind, item.tmdb_id));
	const id = $props.id();
	let trigger = $state<HTMLButtonElement>();
	let menu = $state<MenuPopover>();
	let note = $state<WatchlistNote>();
	let open = $state(false);
	let confirming = $state(false);
	let removeError = $state('');
	let removeRow = $state<HTMLButtonElement>();

	// The note replaces the menu, at the same ⋯ (focus comes back there).
	function editNote() {
		menu?.close();
		note?.show();
	}

	async function cancel() {
		confirming = false;
		removeError = '';
		await tick();
		removeRow?.focus();
	}

	async function remove() {
		if (entry.busy) return;
		const account = watchlist.generation;
		removeError = '';
		try {
			await watchlist.remove(item.kind, item.tmdb_id);
			if (account !== watchlist.generation) return;
			menu?.close();
			toast.success(`Removed ${item.title} from your watchlist.`);
			onremoved?.();
		} catch (e) {
			if (account === watchlist.generation) removeError = errorMessage(e);
		}
	}
</script>

<!--
	A watchlist card's ⋯ on its bar (from sm; phones have the card's
	actions dialog): the note, and removal with a confirm.
-->
<button
	bind:this={trigger}
	type="button"
	popovertarget="{id}-more"
	aria-haspopup="dialog"
	aria-expanded={open}
	aria-label="More actions for {item.title}"
	class={[stripSquare, 'text-on-screen-muted hover:text-on-screen aria-expanded:bg-on-screen/15']}
>
	<svg aria-hidden="true" viewBox="0 0 16 16" class="size-4" fill="currentColor">
		<circle cx="3" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle
			cx="13"
			cy="8"
			r="1.25"
		/>
	</svg>
</button>
<Tooltip anchor={trigger} text="More actions" />
<MenuPopover
	bind:this={menu}
	bind:open
	id="{id}-more"
	label="More actions for {item.title}"
	anchor={trigger}
	onchange={(value) => {
		if (!value) {
			confirming = false;
			removeError = '';
		}
	}}
	class="w-64"
>
	<div class="py-1">
		<button type="button" data-item onclick={editNote} class={[menuItem, 'hover:bg-raised']}>
			<svg
				aria-hidden="true"
				viewBox="0 0 16 16"
				class={menuIcon}
				fill="none"
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
				><path d="M10.5 2.75l2.75 2.75L6 12.75H3.25V10z M9 4.25l2.75 2.75" /></svg
			>
			{item.notes ? 'Edit note' : 'Add note'}
		</button>
	</div>
	<hr class="border-line" />
	<div class="py-1">
		{#if confirming}
			<InlineConfirm
				confirmLabel="Remove"
				busy={entry.busy}
				error={removeError}
				onconfirm={remove}
				oncancel={cancel}
				class="m-2"
			>
				Remove <strong class="font-semibold">{item.title}</strong> from your watchlist?
			</InlineConfirm>
		{:else}
			<button
				bind:this={removeRow}
				type="button"
				data-item
				onclick={() => (confirming = true)}
				class={[menuItem, 'text-danger hover:bg-danger/10']}
			>
				{@render trashIcon()}Remove from watchlist
			</button>
		{/if}
	</div>
</MenuPopover>
<WatchlistNote bind:this={note} {item} anchor={trigger} {onsaved} />
