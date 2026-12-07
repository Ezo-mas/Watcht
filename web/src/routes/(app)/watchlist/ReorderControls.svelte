<script lang="ts">
	import Tooltip from '#lib/components/Tooltip.svelte';

	interface Props {
		reordering: boolean;
		/** Only in Your order; otherwise the button is off and says why. */
		canReorder: boolean;
		/** The rest of the list is loading before Reorder turns on. */
		preparing: boolean;
		ontoggle: () => void;
		/** The green check: done reordering. */
		onfinish: () => void;
	}

	let { reordering, canReorder, preparing, ontoggle, onfinish }: Props = $props();
	const uid = $props.id();
	let reorderButton = $state<HTMLButtonElement>();
	let doneButton = $state<HTMLButtonElement>();

	/** Focus for after Done: the Reorder button, which stays. */
	export function focus() {
		reorderButton?.focus();
	}
</script>

<!--
	Reorder, by the heading (DESIGN.md, Watchlist): a toggle, and while it's
	on, a green check to finish. Each move saves as it's dropped, so the
	check only ends the mode; it's there so finishing is an obvious step.
-->
<button
	bind:this={reorderButton}
	type="button"
	aria-pressed={reordering}
	aria-disabled={!canReorder || preparing || undefined}
	aria-busy={preparing || undefined}
	aria-describedby={canReorder ? undefined : `${uid}-reorder-off`}
	onclick={ontoggle}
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
{#if reordering}
	<button
		bind:this={doneButton}
		type="button"
		aria-label="Done reordering"
		data-reorder-done
		onclick={onfinish}
		class="grid size-10 place-items-center rounded-md bg-watched text-surface transition-colors hover:bg-watched-hover sm:size-8"
	>
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			class="size-4"
			fill="none"
			stroke="currentColor"
			stroke-width="2.2"
			stroke-linecap="round"
			stroke-linejoin="round"><path d="m3 8 3 3 7-7" /></svg
		>
	</button>
	<Tooltip anchor={doneButton} text="Done reordering" />
{/if}
