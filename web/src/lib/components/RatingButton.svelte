<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { tick, untrack } from 'svelte';
	import { errorMessage } from '#lib/errors.js';
	import { useRatings, type RatingTarget } from '#lib/ratings.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import InlineConfirm from './InlineConfirm.svelte';
	import MenuPopover, { menuItem, trashIcon } from './MenuPopover.svelte';

	let { kind, tmdbId, title }: RatingTarget = $props();
	const ratings = useRatings();
	const entry = $derived(ratings.entry(kind, tmdbId));
	const id = $props.id();
	const scores = Array.from({ length: 10 }, (_, index) => index + 1);
	const caption = $derived(
		entry.loadError
			? 'Retry rating'
			: entry.rating === undefined
				? 'Loading rating…'
				: entry.rating
					? `Your rating: ${entry.rating.value}/10`
					: 'Rate it'
	);
	const ready = $derived(entry.rating !== undefined && !entry.loadError);
	let trigger = $state<HTMLButtonElement>();
	let removeButton = $state<HTMLButtonElement>();
	let menu = $state<MenuPopover>();
	let open = $state(false);
	let confirming = $state(false);
	let problem = $state('');

	$effect(() => {
		void ratings.generation;
		const target = { kind, tmdbId };
		untrack(() => {
			menu?.close();
			void ratings.load(target.kind, target.tmdbId);
		});
	});

	function changed(isOpen: boolean) {
		if (isOpen) {
			confirming = false;
			problem = '';
		}
	}

	async function cancelRemove() {
		confirming = false;
		problem = '';
		await tick();
		removeButton?.focus();
	}

	async function save(value: number | null) {
		if (entry.busy) return;
		if (value !== null && entry.rating?.value === value) {
			menu?.close();
			return;
		}
		const account = ratings.generation;
		const target = { kind, tmdbId, title };
		const stillHere = () =>
			account === ratings.generation && target.kind === kind && target.tmdbId === tmdbId;
		problem = '';
		try {
			if (!(await ratings.save(target.kind, target.tmdbId, value))) return;
		} catch (e) {
			if (account !== ratings.generation) return;
			const message = errorMessage(e);
			if (stillHere() && open) problem = message;
			else toast.error(message);
			return;
		}
		if (account !== ratings.generation) return;
		if (stillHere()) menu?.close();
		toast.success(
			value === null
				? `Removed your rating for ${target.title}.`
				: `Rated ${target.title} ${value}/10.`
		);
		await invalidate('app:ratings');
	}
</script>

<button
	bind:this={trigger}
	type="button"
	aria-label="{caption} for {title}"
	aria-describedby={entry.loadError ? `${id}-error` : undefined}
	aria-haspopup={ready ? 'dialog' : undefined}
	aria-expanded={ready ? open : undefined}
	aria-busy={entry.busy || undefined}
	aria-disabled={entry.busy || undefined}
	popovertarget={ready && !entry.busy ? id : undefined}
	onclick={() => {
		if (entry.loadError) void ratings.load(kind, tmdbId);
	}}
	class={[
		'inline-flex h-10 w-full items-center gap-2.5 rounded-md border px-4 text-sm font-medium transition-colors',
		entry.rating && ready
			? 'border-accent/60 bg-accent/10 text-accent-text hover:bg-accent/15 aria-expanded:bg-accent/15'
			: 'border-line text-ink hover:border-line-strong hover:bg-raised aria-expanded:bg-raised',
		entry.busy && 'cursor-wait opacity-60'
	]}
>
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class="size-4 shrink-0"
		fill={entry.rating && ready ? 'currentColor' : 'none'}
		stroke="currentColor"
		stroke-width="1.6"
		stroke-linejoin="round"
	>
		<path d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z" />
	</svg>
	{caption}
</button>
{#if entry.loadError}
	<p id="{id}-error" role="alert" class="text-xs text-danger">{entry.loadError}</p>
{/if}

<MenuPopover
	bind:this={menu}
	{id}
	title="Your rating"
	anchor={trigger}
	bind:open
	onchange={changed}
	error={confirming ? '' : problem}
	class="w-72"
>
	{#if confirming}
		<InlineConfirm
			confirmLabel="Remove rating"
			busy={entry.busy}
			error={problem}
			onconfirm={() => void save(null)}
			oncancel={cancelRemove}
			class="m-2"
		>
			Remove your rating for <strong class="font-semibold">{title}</strong>?
		</InlineConfirm>
	{:else}
		<div class="grid grid-cols-5 gap-1.5 p-3">
			{#each scores as score (score)}
				<button
					type="button"
					data-item
					aria-label="{score} out of 10"
					aria-pressed={entry.rating?.value === score}
					aria-disabled={entry.busy || undefined}
					onclick={() => void save(score)}
					class="grid min-h-11 place-items-center rounded-md border border-line bg-field text-sm font-semibold text-ink tabular-nums hover:border-line-strong hover:bg-raised aria-disabled:cursor-wait aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
				>
					{score}
				</button>
			{/each}
		</div>
		{#if entry.rating}
			<button
				bind:this={removeButton}
				type="button"
				data-item
				aria-disabled={entry.busy || undefined}
				onclick={() => {
					if (!entry.busy) {
						confirming = true;
						problem = '';
					}
				}}
				class={[menuItem, 'border-t border-line text-danger hover:bg-danger/10']}
			>
				{@render trashIcon()}
				Remove rating
			</button>
		{/if}
	{/if}
</MenuPopover>
