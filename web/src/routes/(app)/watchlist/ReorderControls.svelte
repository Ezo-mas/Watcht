<script lang="ts">
	import Tooltip from '#lib/components/Tooltip.svelte';

	interface Props {
		reordering: boolean;
		/** Only in Your order; otherwise the button is off and says why. */
		canReorder: boolean;
		/** The rest of the list is loading before Reorder turns on. */
		preparing: boolean;
		ontoggle: () => void;
		/** Ends reorder mode. */
		onfinish: () => void;
	}

	let { reordering, canReorder, preparing, ontoggle, onfinish }: Props = $props();
	const uid = $props.id();
	let reorderButton = $state<HTMLButtonElement>();

	/** Restores focus after finishing. */
	export function focus() {
		reorderButton?.focus();
	}
</script>

<button
	bind:this={reorderButton}
	type="button"
	aria-label={reordering ? 'Done reordering' : undefined}
	aria-disabled={!canReorder || preparing || undefined}
	aria-busy={preparing || undefined}
	aria-describedby={canReorder ? undefined : `${uid}-reorder-off`}
	onclick={reordering ? onfinish : ontoggle}
	class={[
		'inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-colors sm:h-8',
		!canReorder
			? 'cursor-not-allowed border-line text-muted opacity-60'
			: reordering
				? 'border-on-watched-part bg-watched-part text-on-watched-part hover:text-on-screen'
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
				d={reordering
					? 'm3 8 3 3 7-7'
					: 'M8 1.75v12.5M1.75 8h12.5M6.25 3.5 8 1.75 9.75 3.5M6.25 12.5 8 14.25l1.75-1.75M3.5 6.25 1.75 8l1.75 1.75M12.5 6.25 14.25 8l-1.75 1.75'}
			/></svg
		>
	{/if}
	{reordering ? 'Done' : 'Reorder'}
</button>
<span id="{uid}-reorder-off" hidden>Sort by your order to reorder.</span>
{#if !reordering}
	<Tooltip
		anchor={reorderButton}
		text={!canReorder ? 'Sort by Your order to reorder' : 'Drag titles into your order'}
	/>
{/if}
