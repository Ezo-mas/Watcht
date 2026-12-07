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
	import TitleCard from '#lib/components/TitleCard.svelte';
	import WatchlistNote from '#lib/components/WatchlistNote.svelte';
	import { formatDay } from '#lib/format.js';
	import { startDrag } from '#lib/grid-drag.js';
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
	import ReorderControls from './ReorderControls.svelte';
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
	let reorderControls = $state<ReorderControls>();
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

	// The green check ends Reorder; focus goes to the Reorder button, which stays.
	async function finishReorder() {
		await order.finishReorder();
		await tick();
		reorderControls?.focus();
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
		<ReorderControls
			bind:this={reorderControls}
			reordering={order.reordering}
			canReorder={order.canReorder}
			preparing={order.preparing}
			ontoggle={() => void order.toggleReorder()}
			onfinish={() => void finishReorder()}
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
				<TitleCard
					href={item.kind === 'movie'
						? resolve('/(app)/movies/[id]', { id: String(item.tmdb_id) })
						: resolve('/(app)/shows/[id]', { id: String(item.tmdb_id) })}
					poster={item.poster_url}
					label={item.title}
					linkId="listed-{item.id}"
					title={{
						kind: item.kind,
						tmdbId: item.tmdb_id,
						name: item.title,
						release: item.release_date,
						community: item.vote_average
					}}
					listed={{ kind: item.kind, tmdbId: item.tmdb_id, title: item.title }}
					checkId="mark-listed-{item.id}"
					onwatched={() => void removed(item)}
					onunlisted={() => void removed(item)}
					quick={!order.reordering}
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
					{#snippet overlay()}
						<WatchlistNote {item} reordering={order.reordering} onsaved={noteSaved} />
					{/snippet}
				</TitleCard>
				{#if order.reordering}
					{@const held = order.grabbed?.id === item.id}
					<!-- The drag handle, over the poster's top-left corner (the rating badge is top-right). -->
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
