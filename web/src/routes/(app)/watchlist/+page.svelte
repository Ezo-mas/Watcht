<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { prefersReducedMotion } from 'svelte/motion';
	import { scale } from 'svelte/transition';
	import type { WatchlistItem, WatchlistView } from '#lib/api/types.js';
	import Button from '#lib/components/Button.svelte';
	import Kbd from '#lib/components/Kbd.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import StripRating from '#lib/components/StripRating.svelte';
	import StripWatchlist from '#lib/components/StripWatchlist.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import WatchlistButton from '#lib/components/WatchlistButton.svelte';
	import WatchlistMark from '#lib/components/WatchlistMark.svelte';
	import WatchlistMore from '#lib/components/WatchlistMore.svelte';
	import WatchlistNote from '#lib/components/WatchlistNote.svelte';
	import ListChooser from '#lib/components/ListChooser.svelte';
	import { formatDay } from '#lib/format.js';
	import { startDrag } from '#lib/grid-drag.js';
	import { tmdbPercent } from '#lib/media.js';
	import { searchOverlay } from '#lib/search-overlay.svelte.js';
	import { WatchlistOrder } from '#lib/watchlist-reorder.svelte.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import {
		moveItem,
		orderLabel,
		reconcileWatchlistPage,
		sortLabel,
		watchlistViewQuery
	} from '#lib/watchlist-view.js';
	import type { PageProps } from './$types';
	import WatchlistToolbar from './WatchlistToolbar.svelte';

	let { data }: PageProps = $props();
	const view = $derived(data.view);
	const accepted = $derived.by(() => {
		const snapshot = data.watchlist;
		const requestedAt = data.watchlistRequestedAt;
		// Accept only when load data changes. Membership changes are handled by
		// local callbacks so removing a first-page title cannot discard later pages.
		// The list fills the shared state here, before the cards render: from an
		// effect, the cards' own membership reads would each have been sent first.
		return untrack(() => {
			const page = reconcileWatchlistPage(snapshot, (item) =>
				watchlist.removedSince(item, requestedAt)
			);
			watchlist.seed(page.items, requestedAt);
			return page;
		});
	});
	let items = $derived(accepted.items);
	let offset = $derived(accepted.next_offset);
	let heading = $state<HTMLElement>();
	const watchlist = useWatchlist();
	const uid = $props.id();
	// Cards slide into place and fade out as they go; not with reduced motion.
	const motion = $derived(prefersReducedMotion.current ? 0 : 220);
	// Loading more and Reorder, against the items and offset above.
	const order = new WatchlistOrder({
		get items() {
			return items;
		},
		set items(next) {
			items = next;
		},
		get offset() {
			return offset;
		},
		set offset(next) {
			offset = next;
		},
		get loaded() {
			return data.watchlist;
		},
		get view() {
			return view;
		},
		get generation() {
			return watchlist.generation;
		},
		seed: (fresh, requestedAt) => watchlist.seed(fresh, requestedAt),
		focusHandle
	});

	/** The pointer drag in progress: ends it without saving. */
	let stopDrag: (() => void) | null = null;
	function endDrag() {
		stopDrag?.();
		stopDrag = null;
		dragging = null;
	}

	// A new view (sort, direction) or a reload ends reordering and any drag.
	$effect(() => {
		void data.view;
		untrack(() => {
			order.reset();
			endDrag();
		});
	});

	// Leaving the page mid-drag drops nothing (and leaves no copy behind).
	$effect(() => () => endDrag());

	// The sort goes into the URL, replacing the entry, so reload and Back keep it.
	function setView(next: WatchlistView) {
		if (order.preparing) return;
		order.announce(
			`Sorted by ${sortLabel(next.sort).toLowerCase()}, ${orderLabel(next).toLowerCase()}.`
		);
		const query = watchlistViewQuery(next);
		const target = query ? resolve(`/(app)/watchlist?${query}`) : resolve('/(app)/watchlist');
		void goto(target, { replace: true, reset: false });
	}

	async function more() {
		const fresh = await order.more();
		if (fresh?.length) {
			await tick();
			document.getElementById(`listed-${fresh[0].id}`)?.focus();
		}
	}

	async function removed(item: WatchlistItem) {
		order.listChanged();
		const at = items.findIndex((i) => i.id === item.id);
		const next = items[at + 1] ?? items[at - 1];
		items = items.filter((i) => i.id !== item.id);
		if (offset !== null && at >= 0) offset = Math.max(0, offset - 1);
		await tick();
		const target = next && document.getElementById(`listed-${next.id}`);
		if (target) target.focus();
		else heading?.focus();
	}

	function noteSaved(saved: WatchlistItem) {
		items = items.map((i) => (i.id === saved.id ? { ...i, notes: saved.notes } : i));
	}

	/** The card being dragged with the pointer: the placeholder look. */
	let dragging = $state<number | null>(null);
	let grid = $state<HTMLUListElement>();
	let reorderButton = $state<HTMLButtonElement>();
	// Focus is being moved back to a handle after its card moved in the DOM.
	let holdFocus = false;

	function dragFrom(event: PointerEvent, item: WatchlistItem) {
		if (!grid || !order.beginPointer()) return;
		const original = items;
		const stamp = order.stamp();
		endDrag();
		stopDrag = startDrag(event, item.id, {
			grid,
			indexOf: (id) => items.findIndex((i) => i.id === id),
			move: (id, to) => {
				const from = items.findIndex((i) => i.id === id);
				if (from >= 0 && from !== to) items = moveItem(items, from, to);
			},
			start: (id) => (dragging = id),
			drop: (id) => {
				stopDrag = null;
				dragging = null;
				void order.save(id, original, stamp);
			},
			cancel: (id) => {
				stopDrag = null;
				dragging = null;
				void order.cancelMove(id, original, stamp);
			}
		});
	}

	async function focusHandle(id: number) {
		holdFocus = true;
		await tick();
		document.getElementById(`handle-${id}`)?.focus();
		holdFocus = false;
	}

	function handleBlur(item: WatchlistItem) {
		if (!holdFocus && order.grabbed?.id === item.id) void order.finishGrab(true);
	}
</script>

<svelte:head><title>Watchlist · watcht</title></svelte:head>

<WatchlistToolbar {view} onview={setView} disabled={order.preparing} />
<div class="flex flex-wrap items-center justify-between gap-4 py-4">
	<div>
		<h1 bind:this={heading} tabindex="-1" class="text-2xl font-bold text-ink">Watchlist</h1>
	</div>
	<div class="flex items-center gap-2">
		<button
			bind:this={reorderButton}
			type="button"
			aria-pressed={order.reordering}
			aria-disabled={!order.canReorder || order.preparing || undefined}
			aria-busy={order.preparing || undefined}
			aria-describedby={order.canReorder ? undefined : `${uid}-reorder-off`}
			onclick={() => order.toggleReorder()}
			class={[
				'inline-flex h-8 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors',
				!order.canReorder
					? 'cursor-not-allowed border-line text-muted opacity-60'
					: order.reordering
						? 'border-accent bg-accent/15 text-ink'
						: 'border-line text-ink hover:border-line-strong hover:bg-canvas',
				order.preparing && 'cursor-wait'
			]}
		>
			{#if order.preparing}
				<span
					aria-hidden="true"
					class="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
				></span>
			{:else}
				<!-- Four arrows out from the middle: move. -->
				<svg
					aria-hidden="true"
					viewBox="0 0 16 16"
					class="size-4"
					fill="none"
					stroke="currentColor"
					stroke-width="1.6"
					stroke-linecap="round"
					stroke-linejoin="round"
					><path
						d="M8 1.75v12.5M1.75 8h12.5M6.25 3.5 8 1.75 9.75 3.5M6.25 12.5 8 14.25l1.75-1.75M3.5 6.25 1.75 8l1.75 1.75M12.5 6.25 14.25 8l-1.75 1.75"
					/></svg
				>
			{/if}
			Reorder
		</button>
		<span id="{uid}-reorder-off" hidden>Sort by your order to reorder.</span>
		<Tooltip
			anchor={reorderButton}
			text={!order.canReorder
				? 'Sort by Your order to reorder'
				: order.reordering
					? 'Stop reordering'
					: 'Drag titles into your order'}
		/>
		<Button variant="quiet" onclick={() => (searchOverlay.open = true)}>
			Search
			<span aria-hidden="true" class="max-sm:hidden"><Kbd>/</Kbd></span>
		</Button>
	</div>
</div>
<p
	id="{uid}-how"
	class={[
		'rounded-sm px-4 py-3 text-sm',
		order.reordering ? 'bg-accent/15 text-ink' : 'bg-raised text-muted'
	]}
>
	{#if order.reordering}
		Drag a title by its handle to move it, or focus a handle and use the arrow keys (Enter drops it,
		Escape cancels). Each move saves as you drop it.
	{:else}
		Movies and shows you plan to watch, in your order.
	{/if}
</p>
<p role="status" class="sr-only">{order.announcement}</p>

{#if items.length === 0 && offset === null}
	<div class="mt-6 flex max-w-2xl flex-col items-start gap-3">
		<p class="text-sm text-ink">
			Your watchlist is empty. Find a movie or show and choose “Add to watchlist” from its page.
		</p>
		<p class="text-sm text-muted">
			Movies leave this list when you mark them watched. Shows stay until you remove them.
		</p>
	</div>
{:else}
	<ul
		bind:this={grid}
		aria-busy={order.saving || undefined}
		class="relative mt-5 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-x-4 sm:gap-y-6"
	>
		{#each items as item (item.id)}
			{@const rating = tmdbPercent(item.vote_average)}
			{@const released = item.release_date ? formatDay(item.release_date) : ''}
			<li
				data-drag-id={item.id}
				animate:flip={{ duration: motion }}
				out:scale={{ duration: motion, start: 0.92 }}
				class={[
					'relative rounded-sm',
					dragging === item.id &&
						'opacity-35 outline-2 outline-offset-4 outline-accent outline-dashed',
					order.grabbed?.id === item.id && 'outline-2 outline-offset-4 outline-accent'
				]}
			>
				<PosterCard
					href={item.kind === 'movie'
						? resolve('/(app)/movies/[id]', { id: String(item.tmdb_id) })
						: resolve('/(app)/shows/[id]', { id: String(item.tmdb_id) })}
					poster={item.poster_url}
					label={item.title}
					linkId="listed-{item.id}"
				>
					<span
						title={item.title}
						class="block truncate text-[0.9375rem] leading-snug font-semibold text-ink group-hover/link:underline"
						>{item.title}</span
					>
					{#if released}
						<span class="mt-0.5 block text-xs text-muted tabular-nums"
							><span class="sr-only"
								>{item.kind === 'movie' ? 'Released' : 'First aired'}
							</span>{released}</span
						>
					{/if}
					{#snippet bar()}
						<WatchlistMark {item} onwatched={() => void removed(item)} />
						<StripWatchlist
							target={{ kind: item.kind, tmdbId: item.tmdb_id, title: item.title }}
							onremoved={() => void removed(item)}
						/>
						<span class="flex max-sm:hidden"
							><WatchlistMore
								{item}
								onsaved={noteSaved}
								onremoved={() => void removed(item)}
							/></span
						>
						<StripRating
							{rating}
							target={{ kind: item.kind, tmdbId: item.tmdb_id, title: item.title }}
						/>
					{/snippet}
					{#snippet actions(close)}
						<Button
							variant="quiet"
							class="h-10"
							onclick={() => {
								close();
								document.getElementById(`mark-listed-${item.id}`)?.click();
							}}>Mark as watched</Button
						>
						<WatchlistButton
							kind={item.kind}
							tmdbId={item.tmdb_id}
							title={item.title}
							onremoved={() => void removed(item)}
						/>
						<ListChooser
							kind={item.kind}
							tmdbId={item.tmdb_id}
							title={item.title}
							onremoved={() => void removed(item)}
						/>
						<WatchlistNote {item} button onsaved={noteSaved} />
					{/snippet}
				</PosterCard>
				{#if item.notes}<p
						data-drag-hide
						title={item.notes}
						class="mt-1.5 line-clamp-2 px-1 text-center text-xs leading-relaxed text-muted"
					>
						<span class="sr-only">Your note: </span>{item.notes}
					</p>{/if}
				{#if order.reordering}
					{@const held = order.grabbed?.id === item.id}
					<!-- The drag handle, over the poster's top-left corner (the ⋯ is top-right on phones). -->
					<button
						id="handle-{item.id}"
						type="button"
						aria-label={held
							? `Move ${item.title}`
							: `Move ${item.title}, position ${order.position(item.id)}`}
						aria-describedby={held ? undefined : `${uid}-how`}
						aria-pressed={held}
						data-grabbed={held || undefined}
						onpointerdown={(e) => dragFrom(e, item)}
						onkeydown={(e) => order.handleKey(e, item)}
						onblur={() => handleBlur(item)}
						class="absolute top-1.5 left-1.5 z-20 grid size-10 cursor-grab touch-none place-items-center rounded-md border border-white/20 bg-screen/80 text-on-screen backdrop-blur-sm hover:bg-screen focus-visible:outline-on-screen-accent active:cursor-grabbing data-grabbed:border-accent data-grabbed:bg-accent data-grabbed:text-on-accent sm:size-9"
					>
						<svg aria-hidden="true" viewBox="0 0 16 16" class="size-4" fill="currentColor"
							><circle cx="5.75" cy="3.5" r="1.25" /><circle cx="10.25" cy="3.5" r="1.25" /><circle
								cx="5.75"
								cy="8"
								r="1.25"
							/><circle cx="10.25" cy="8" r="1.25" /><circle cx="5.75" cy="12.5" r="1.25" /><circle
								cx="10.25"
								cy="12.5"
								r="1.25"
							/></svg
						>
					</button>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<div class="mt-6 flex flex-col items-start gap-3">
	<Notice tone="error" message={order.problem} />
	{#if offset !== null}
		<Button variant="quiet" busy={order.busy} onclick={more}
			>{order.busy ? 'Loading…' : order.problem ? 'Try again' : 'Load more'}</Button
		>
	{/if}
</div>
