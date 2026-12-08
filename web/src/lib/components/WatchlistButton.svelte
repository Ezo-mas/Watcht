<script lang="ts">
	import { untrack } from 'svelte';
	import type { WatchlistKind } from '#lib/api/types.js';
	import { errorMessage } from '#lib/errors.js';
	import { stripIcon, stripListHover, stripSquare } from '#lib/strip.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import InlineConfirm from './InlineConfirm.svelte';
	import MenuPopover from './MenuPopover.svelte';
	import Tooltip from './Tooltip.svelte';

	interface Props {
		kind: WatchlistKind;
		tmdbId: number;
		title: string;
		compact?: boolean;
		/**
		 * Listed, it offers confirmed removal (the chooser's row, a title
		 * page's button); otherwise the shortcut is inert once saved.
		 */
		allowRemove?: boolean;
		onremoved?: () => void;
		/** After this button added the title (a card hides it then and moves focus on). */
		onadded?: () => void;
	}

	let {
		kind,
		tmdbId,
		title,
		compact = false,
		allowRemove = false,
		onremoved,
		onadded
	}: Props = $props();
	const watchlist = useWatchlist();
	const entry = $derived(watchlist.entry(kind, tmdbId));
	const listed = $derived(entry.ready && entry.item !== null);
	const removable = $derived(listed && allowRemove);
	const waiting = $derived(entry.busy || (!entry.ready && !entry.error));
	const label = $derived(
		entry.error
			? `Retry loading watchlist for ${title}`
			: !entry.ready
				? `Loading watchlist for ${title}`
				: listed
					? allowRemove
						? `Remove ${title} from watchlist`
						: `${title} is on your watchlist`
					: `Add ${title} to watchlist`
	);
	// The card's tooltip: what a click does, without the title the card shows.
	const tip = $derived(
		entry.error
			? 'Retry loading watchlist'
			: !entry.ready
				? 'Loading watchlist…'
				: listed
					? 'On your watchlist'
					: 'Add to watchlist'
	);
	const id = $props.id();
	let trigger = $state<HTMLButtonElement>();
	let menu = $state<MenuPopover>();
	let open = $state(false);
	let removeError = $state('');

	$effect(() => {
		void watchlist.generation;
		const targetKind = kind;
		const targetId = tmdbId;
		untrack(() => void watchlist.load(targetKind, targetId));
	});

	async function activate() {
		if (entry.busy) return;
		const account = watchlist.generation;
		if (entry.error) {
			await watchlist.load(kind, tmdbId, true);
			return;
		}
		if (!entry.ready || listed) return;
		try {
			const saved = await watchlist.save(kind, tmdbId);
			if (saved) {
				toast.success(`Added ${title} to your watchlist.`);
				onadded?.();
			}
		} catch (e) {
			if (account === watchlist.generation) toast.error(errorMessage(e));
		}
	}

	async function remove() {
		if (entry.busy) return;
		const account = watchlist.generation;
		removeError = '';
		try {
			await watchlist.remove(kind, tmdbId);
			if (account !== watchlist.generation) return;
			menu?.close();
			toast.success(`Removed ${title} from your watchlist.`);
			onremoved?.();
		} catch (e) {
			if (account === watchlist.generation) removeError = errorMessage(e);
		}
	}
</script>

<button
	bind:this={trigger}
	type="button"
	aria-label={label}
	aria-pressed={entry.ready ? listed : undefined}
	aria-busy={waiting || undefined}
	aria-disabled={waiting || (listed && !allowRemove) || undefined}
	aria-describedby={entry.error ? `${id}-error` : undefined}
	aria-haspopup={removable ? 'dialog' : undefined}
	aria-expanded={removable ? open : undefined}
	popovertarget={removable && !entry.busy ? `${id}-remove` : undefined}
	title={compact ? undefined : label}
	onclick={activate}
	class={[
		compact
			? [
					stripSquare,
					'transition-colors',
					listed
						? 'bg-listed text-on-listed'
						: [
								'text-on-screen-muted',
								entry.ready && !waiting && !entry.error ? stripListHover : 'hover:text-on-screen'
							]
				]
			: [
					'group/wl inline-flex h-10 w-full items-center gap-2.5 rounded-md border px-4 text-sm font-medium transition-colors',
					listed
						? ['border-listed/50 bg-listed/10 text-listed', allowRemove && 'hover:bg-listed/20']
						: 'border-line text-ink hover:border-line-strong hover:bg-raised'
				],
		waiting ? 'cursor-wait opacity-60' : listed && !allowRemove ? 'cursor-default' : ''
	]}
>
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class={compact ? stripIcon : 'size-4 shrink-0'}
		fill={listed && !compact ? 'currentColor' : 'none'}
		stroke="currentColor"
		stroke-width="1.8"
		stroke-linecap="round"
		stroke-linejoin="round"
	>
		<path d="M4 2h8v12l-4-2.75L4 14z" />
	</svg>
	{#if !compact}
		{#if removable}
			<!-- Says what a click does on hover and keyboard focus. -->
			<span class="group-hover/wl:hidden group-focus-visible/wl:hidden">On your watchlist</span>
			<span aria-hidden="true" class="hidden group-hover/wl:inline group-focus-visible/wl:inline"
				>Remove from watchlist…</span
			>
		{:else}
			{entry.error
				? 'Retry watchlist'
				: !entry.ready
					? 'Loading watchlist…'
					: listed
						? 'On your watchlist'
						: 'Add to watchlist'}
		{/if}
	{/if}
</button>
{#if compact}<Tooltip anchor={trigger} text={tip} />{/if}
{#if entry.error}
	<span id="{id}-error" class={compact ? 'sr-only' : 'text-xs text-danger'}>{entry.error}</span>
{/if}
{#if allowRemove}
	<MenuPopover
		bind:this={menu}
		id="{id}-remove"
		label="Remove {title} from watchlist"
		anchor={trigger}
		bind:open
		onchange={() => (removeError = '')}
	>
		<InlineConfirm
			confirmLabel="Remove"
			busy={entry.busy}
			error={removeError}
			onconfirm={remove}
			oncancel={() => menu?.close()}
			class="m-2"
		>
			Remove <strong class="font-semibold">{title}</strong> from your watchlist?
		</InlineConfirm>
	</MenuPopover>
{/if}
