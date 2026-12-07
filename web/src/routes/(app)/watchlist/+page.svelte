<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { prefersReducedMotion } from 'svelte/motion';
	import { scale } from 'svelte/transition';
	import { moveWatchlistItem, watchlistPage } from '#lib/api/watchlist.js';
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
	import { errorMessage } from '#lib/errors.js';
	import { formatDay } from '#lib/format.js';
	import { startDrag } from '#lib/grid-drag.js';
	import { tmdbPercent } from '#lib/media.js';
	import { searchOverlay } from '#lib/search-overlay.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist, watchlistRevision } from '#lib/watchlist.svelte.js';
	import {
		moveItem,
		moveTarget,
		orderLabel,
		reconcileWatchlistPage,
		restoreOrder,
		sameOrder,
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
		return untrack(() =>
			reconcileWatchlistPage(snapshot, (item) => watchlist.removedSince(item, requestedAt))
		);
	});
	let items = $derived(accepted.items);
	let offset = $derived(accepted.next_offset);
	let busy = $state(false);
	let problem = $state('');
	let heading = $state<HTMLElement>();
	let version = 0;
	const watchlist = useWatchlist();
	const uid = $props.id();
	// Cards slide into place and fade out as they go; not with reduced motion.
	const motion = $derived(prefersReducedMotion.current ? 0 : 220);

	$effect(() => {
		const loaded = data.watchlist.items;
		const requestedAt = data.watchlistRequestedAt;
		untrack(() => watchlist.seed(loaded, requestedAt));
	});

	// A new view (sort, direction) or a reload ends reordering.
	$effect(() => {
		void data.view;
		untrack(() => {
			reordering = false;
			grabbed = null;
		});
	});

	// The sort goes into the URL, replacing the entry, so reload and Back keep it.
	function setView(next: WatchlistView) {
		announce(`Sorted by ${sortLabel(next.sort).toLowerCase()}, ${orderLabel(next).toLowerCase()}.`);
		const query = watchlistViewQuery(next);
		const target = query ? resolve(`/(app)/watchlist?${query}`) : resolve('/(app)/watchlist');
		void goto(target, { replace: true, reset: false });
	}

	/** The next page in the current view; null when the list changed meanwhile. */
	async function fetchPage(limit: number): Promise<WatchlistItem[] | null> {
		if (offset === null) return [];
		const started = version;
		const account = watchlist.generation;
		const requestedAt = watchlistRevision();
		const next = await watchlistPage(offset, limit, undefined, view);
		if (started !== version || account !== watchlist.generation) return null;
		const seen = new Set(items.map((item) => item.id));
		const fresh = next.items.filter((item) => !seen.has(item.id));
		watchlist.seed(fresh, requestedAt);
		items = [...items, ...fresh];
		offset = next.next_offset;
		return fresh;
	}

	async function more() {
		if (offset === null || busy) return;
		busy = true;
		problem = '';
		try {
			const fresh = await fetchPage(50);
			if (fresh?.length) {
				await tick();
				document.getElementById(`listed-${fresh[0].id}`)?.focus();
			}
		} catch (e) {
			problem = errorMessage(e);
		} finally {
			busy = false;
		}
	}

	async function removed(item: WatchlistItem) {
		version++;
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

	// Reordering (DESIGN.md, Watchlist): only in your order. It loads the
	// rest of the list first, so every move is between known neighbours and
	// the order can be kept here after a move instead of reloading pages.

	let reordering = $state(false);
	let preparing = $state(false);
	let saving = $state(false);
	/** The card being dragged with the pointer: the placeholder look. */
	let dragging = $state<number | null>(null);
	/** The card picked up with the keyboard, and the order before it moved. */
	let grabbed = $state<{ id: number; original: WatchlistItem[] } | null>(null);
	let grid = $state<HTMLUListElement>();
	let reorderButton = $state<HTMLButtonElement>();
	let announcement = $state('');
	// Focus is being moved back to a handle after its card moved in the DOM.
	let holdFocus = false;
	const canReorder = $derived(view.sort === 'rank');

	function announce(text: string) {
		announcement = text;
	}

	function position(id: number) {
		return `${items.findIndex((i) => i.id === id) + 1} of ${items.length}`;
	}

	async function toggleReorder() {
		if (!canReorder || preparing) return;
		if (reordering) {
			await finishGrab(true);
			reordering = false;
			announce('Reorder off.');
			return;
		}
		if (offset !== null) {
			preparing = true;
			problem = '';
			const account = watchlist.generation;
			try {
				while (offset !== null && account === watchlist.generation) await fetchPage(100);
			} catch (e) {
				problem = `Couldn't load the whole list to reorder it. ${errorMessage(e)}`;
				return;
			} finally {
				preparing = false;
			}
			if (account !== watchlist.generation) return;
		}
		reordering = true;
		announce(`Reorder on, ${items.length} titles. Focus a handle and use the arrow keys.`);
	}

	/** Back to the order before the move, without titles removed since. */
	function restore(original: WatchlistItem[]) {
		items = restoreOrder(original, items);
	}

	/** One request for one move; on failure the order goes back and a toast says why. */
	async function save(id: number, original: WatchlistItem[]) {
		const at = items.findIndex((i) => i.id === id);
		if (at < 0) return;
		const moved = items[at];
		if (sameOrder(restoreOrder(original, items), items)) {
			announce(`${moved.title} stays at position ${position(id)}.`);
			return;
		}
		const before = moveTarget(items, at, view.order === 'desc');
		const account = watchlist.generation;
		saving = true;
		try {
			await moveWatchlistItem(moved, before);
			if (account === watchlist.generation)
				announce(`Moved ${moved.title} to position ${position(id)}.`);
		} catch (e) {
			if (account !== watchlist.generation) return;
			restore(original);
			toast.error(`Couldn't move ${moved.title}, so it's back where it was. ${errorMessage(e)}`);
		} finally {
			saving = false;
		}
	}

	function dragFrom(event: PointerEvent, item: WatchlistItem) {
		if (saving || grabbed || !grid) return;
		const original = items;
		startDrag(event, item.id, {
			grid,
			indexOf: (id) => items.findIndex((i) => i.id === id),
			move: (id, to) => {
				const from = items.findIndex((i) => i.id === id);
				if (from >= 0 && from !== to) items = moveItem(items, from, to);
			},
			start: (id) => (dragging = id),
			drop: (id) => {
				dragging = null;
				void save(id, original);
			},
			cancel: (id) => {
				dragging = null;
				restore(original);
				announce(`Move cancelled. ${item.title} is back at position ${position(id)}.`);
			}
		});
	}

	async function focusHandle(id: number) {
		holdFocus = true;
		await tick();
		document.getElementById(`handle-${id}`)?.focus();
		holdFocus = false;
	}

	async function finishGrab(commit: boolean) {
		const held = grabbed;
		if (!held) return;
		grabbed = null;
		if (commit) {
			await save(held.id, held.original);
			return;
		}
		restore(held.original);
		const item = items.find((i) => i.id === held.id);
		await focusHandle(held.id);
		if (item) announce(`Move cancelled. ${item.title} is back at position ${position(item.id)}.`);
	}

	// The handle's keys: arrows move it one place (Home and End to the
	// ends), Enter or Space drops it (saving), Escape puts it back. Moving
	// focus away also drops it.
	async function handleKey(event: KeyboardEvent, item: WatchlistItem) {
		const at = items.findIndex((i) => i.id === item.id);
		let to: number;
		switch (event.key) {
			case 'ArrowUp':
			case 'ArrowLeft':
				to = at - 1;
				break;
			case 'ArrowDown':
			case 'ArrowRight':
				to = at + 1;
				break;
			case 'Home':
				to = 0;
				break;
			case 'End':
				to = items.length - 1;
				break;
			case 'Enter':
			case ' ':
				event.preventDefault();
				if (saving) return;
				if (grabbed?.id === item.id) await finishGrab(true);
				else {
					await finishGrab(true);
					grabbed = { id: item.id, original: items };
					announce(
						`${item.title} picked up, position ${position(item.id)}. Arrow keys move it, Enter drops it, Escape cancels.`
					);
				}
				return;
			case 'Escape':
				if (grabbed?.id !== item.id) return;
				event.preventDefault();
				event.stopPropagation();
				await finishGrab(false);
				return;
			default:
				return;
		}
		event.preventDefault();
		if (saving || at < 0) return;
		if (grabbed && grabbed.id !== item.id) await finishGrab(true);
		grabbed ??= { id: item.id, original: items };
		to = Math.max(0, Math.min(to, items.length - 1));
		if (to === at) return;
		items = moveItem(items, at, to);
		await focusHandle(item.id);
		announce(`${item.title}, position ${position(item.id)}. Enter drops it, Escape cancels.`);
	}

	function handleBlur(item: WatchlistItem) {
		if (!holdFocus && grabbed?.id === item.id) void finishGrab(true);
	}
</script>

<svelte:head><title>Watchlist · watcht</title></svelte:head>

<WatchlistToolbar {view} onview={setView} />
<div class="flex flex-wrap items-center justify-between gap-4 py-4">
	<div>
		<h1 bind:this={heading} tabindex="-1" class="text-2xl font-bold text-ink">Watchlist</h1>
	</div>
	<div class="flex items-center gap-2">
		<button
			bind:this={reorderButton}
			type="button"
			aria-pressed={reordering}
			aria-disabled={!canReorder || preparing || undefined}
			aria-busy={preparing || undefined}
			aria-describedby={canReorder ? undefined : `${uid}-reorder-off`}
			onclick={toggleReorder}
			class={[
				'inline-flex h-8 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors',
				!canReorder
					? 'cursor-not-allowed border-line text-muted opacity-60'
					: reordering
						? 'border-accent bg-accent/15 text-ink'
						: 'border-line text-ink hover:border-line-strong hover:bg-canvas',
				preparing && 'cursor-wait'
			]}
		>
			{#if preparing}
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
			text={!canReorder
				? 'Sort by Your order to reorder'
				: reordering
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
		reordering ? 'bg-accent/15 text-ink' : 'bg-raised text-muted'
	]}
>
	{#if reordering}
		Drag a title by its handle to move it, or focus a handle and use the arrow keys (Enter drops it,
		Escape cancels). Each move saves as you drop it.
	{:else}
		Movies and shows you plan to watch, in your order.
	{/if}
</p>
<p role="status" class="sr-only">{announcement}</p>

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
		aria-busy={saving || undefined}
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
					grabbed?.id === item.id && 'outline-2 outline-offset-4 outline-accent'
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
						{#if rating}<StripRating {rating} />{/if}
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
				{#if reordering}
					<!-- The drag handle, over the poster's top-left corner (the ⋯ is top-right on phones). -->
					<button
						id="handle-{item.id}"
						type="button"
						aria-label="Move {item.title}, position {position(item.id)}"
						aria-describedby="{uid}-how"
						data-grabbed={grabbed?.id === item.id || undefined}
						onpointerdown={(e) => dragFrom(e, item)}
						onkeydown={(e) => handleKey(e, item)}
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
	<Notice tone="error" message={problem} />
	{#if offset !== null}
		<Button variant="quiet" {busy} onclick={more}
			>{busy ? 'Loading…' : problem ? 'Try again' : 'Load more'}</Button
		>
	{/if}
</div>
