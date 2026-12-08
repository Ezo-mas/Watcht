<script lang="ts">
	import type { Snippet } from 'svelte';
	import Artwork from './Artwork.svelte';

	let {
		title,
		poster,
		anchor,
		actions,
		open = $bindable(false)
	}: {
		title: string;
		poster: string;
		anchor: HTMLElement | undefined;
		actions: Snippet<[close: () => void]>;
		open?: boolean;
	} = $props();
	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let returnTo: HTMLElement | null = null;

	export function show() {
		if (!dialog || open || dialog.open) return;
		returnTo = anchor?.querySelector<HTMLElement>('[data-card-link]') ?? null;
		returnTo?.focus({ preventScroll: true });
		dialog.showModal();
		open = true;
		dialog.focus({ preventScroll: true });
	}
	function close() {
		dialog?.close();
	}
	function closed() {
		open = false;
		if (returnTo?.isConnected && document.activeElement === document.body)
			returnTo.focus({ preventScroll: true });
	}
	function outside(event: MouseEvent) {
		if (!dialog || event.target !== dialog) return;
		const box = dialog.getBoundingClientRect();
		if (
			event.clientX < box.left ||
			event.clientX > box.right ||
			event.clientY < box.top ||
			event.clientY > box.bottom
		)
			close();
	}
</script>

<!-- Native modal dialog makes the background inert and traps focus; Escape closes it. -->
<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	tabindex="-1"
	onclick={outside}
	onclose={closed}
	class="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-lg border border-line bg-surface p-4 text-ink shadow-2xl backdrop:bg-screen/65 backdrop:backdrop-blur-sm"
>
	<div class="mb-4 flex items-center gap-3">
		<Artwork src={poster} kind="poster" label={title} class="w-14 shrink-0 rounded-sm" />
		<h2 id="{id}-title" class="min-w-0 flex-1 text-lg font-semibold">{title}</h2>
		<button
			type="button"
			aria-label="Close card actions"
			onclick={close}
			class="grid size-10 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-ink"
			><span aria-hidden="true" class="text-2xl">×</span></button
		>
	</div>
	<div class="flex flex-col gap-2">{@render actions(close)}</div>
</dialog>
