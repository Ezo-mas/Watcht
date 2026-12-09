<script lang="ts">
	import type { WatchlistItem } from '#lib/api/types.js';
	import { errorMessage } from '#lib/errors.js';
	import { noteButton } from '#lib/note-button.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import Button from './Button.svelte';
	import MenuPopover from './MenuPopover.svelte';
	import Notice from './Notice.svelte';

	interface Props {
		item: WatchlistItem;
		/** The watchlist is being reordered: the button is off. */
		reordering?: boolean;
		/** The saved entry, so the page can show the new note. */
		onsaved?: (item: WatchlistItem) => void;
	}

	let { item, reordering = false, onsaved }: Props = $props();
	const id = $props.id();
	const watchlist = useWatchlist();
	const entry = $derived(watchlist.entry(item.kind, item.tmdb_id));
	const button = $derived(noteButton(item, reordering));
	let trigger = $state<HTMLButtonElement>();
	let wrapper = $state<HTMLElement>();
	let menu = $state<MenuPopover>();
	let editing = $state(false);
	let notes = $state('');
	let problem = $state('');
	// Why the note is showing: a mouse on the button, keyboard focus on it, or a tap.
	let hovered = $state(false);
	let focused = $state(false);
	let tapped = $state(false);
	const revealed = $derived(
		button.mode === 'read' && !button.disabled && !editing && (hovered || focused || tapped)
	);

	function edit() {
		tapped = false;
		const element = menu?.element();
		if (element && !element.matches(':popover-open')) element.showPopover();
	}

	// A tap shows the note (touch has no hover), with Edit in it; a click
	// or the keyboard opens the editor, as there the note is already showing.
	function onclick(event: MouseEvent) {
		if (button.disabled) return;
		if (button.mode === 'read' && (event as PointerEvent).pointerType === 'touch') {
			tapped = !tapped;
			return;
		}
		edit();
	}

	// A tap anywhere else hides a tapped-open note.
	$effect(() => {
		if (!tapped) return;
		const away = (event: PointerEvent) => {
			if (wrapper && !wrapper.contains(event.target as Node)) tapped = false;
		};
		document.addEventListener('pointerdown', away, true);
		return () => document.removeEventListener('pointerdown', away, true);
	});

	$effect(() => {
		if (reordering) tapped = false;
	});

	function opened(value: boolean) {
		editing = value;
		if (!value) return;
		notes = item.notes;
		problem = '';
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (entry.busy) return;
		if (new TextEncoder().encode(notes).length > 2000) {
			problem = 'Your note is too long. Shorten it and try again.';
			return;
		}
		problem = '';
		const cleared = notes.trim() === '' && item.notes !== '';
		try {
			const saved = await watchlist.save(item.kind, item.tmdb_id, { notes });
			if (!saved) return;
			menu?.close();
			toast.success(
				cleared ? `Removed your note on ${item.title}.` : `Saved your note on ${item.title}.`
			);
			onsaved?.(saved);
		} catch (e) {
			problem = errorMessage(e);
		}
	}
</script>

{#snippet pen()}
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class="size-3.5 shrink-0"
		fill="none"
		stroke="currentColor"
		stroke-width="1.6"
		stroke-linecap="round"
		stroke-linejoin="round"
		><path d="M10.5 2.75l2.75 2.75L6 12.75H3.25V10z M9 4.25l2.75 2.75" /></svg
	>
{/snippet}

<!--
	The note on a watchlist entry (DESIGN.md, Watchlist): a button along the
	poster's bottom. Without a note it's "Add note", shown while the card
	is hovered or the button has focus (always on touch screens). With one
	it's "Read note", always shown: hovering or focusing it slides the note
	up over the poster, a tap shows it with Edit, and a click opens the
	editor. Private, up to 2,000 bytes (the server's limit).
-->
<div bind:this={wrapper} class="pointer-events-none absolute inset-0 z-10">
	<!-- The note, sliding up from the poster's bottom edge; clipped to the poster. -->
	{#if button.mode === 'read'}
		<div class="absolute inset-0 overflow-hidden rounded-t-sm">
			<div
				aria-hidden={!tapped}
				data-note-reveal
				class={[
					'absolute inset-x-0 bottom-0 flex max-h-[calc(100%-3rem)] flex-col gap-2 bg-screen/90 px-3 pt-3 pb-14 text-on-screen backdrop-blur-sm transition-transform duration-200 ease-out sm:pb-12',
					revealed ? 'translate-y-0' : 'translate-y-full',
					tapped && 'pointer-events-auto'
				]}
			>
				<p class="line-clamp-[10] text-xs leading-relaxed break-words whitespace-pre-line">
					{item.notes}
				</p>
				{#if tapped}
					<button
						type="button"
						onclick={edit}
						class="inline-flex h-10 items-center gap-1.5 self-start rounded-full border border-white/25 px-3 text-xs font-semibold text-on-screen hover:bg-on-screen/10 focus-visible:outline-on-screen-accent"
						>{@render pen()}Edit note</button
					>
				{/if}
			</div>
		</div>
	{/if}
	<span id="{id}-text" hidden>{item.notes}</span>
	<button
		bind:this={trigger}
		type="button"
		aria-label={button.name}
		aria-describedby={button.mode === 'read' ? `${id}-text` : undefined}
		aria-haspopup="dialog"
		aria-expanded={editing}
		disabled={button.disabled}
		data-note-button={button.mode}
		{onclick}
		onpointerenter={(e) => (hovered = e.pointerType === 'mouse')}
		onpointerleave={() => (hovered = false)}
		onfocus={(e) => (focused = e.currentTarget.matches(':focus-visible'))}
		onblur={() => (focused = false)}
		class={[
			'pointer-events-auto absolute bottom-1.5 left-1/2 inline-flex h-10 -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/20 bg-screen/80 px-3 text-xs font-semibold whitespace-nowrap text-on-screen shadow-[0_2px_8px_rgb(0_0_0/0.35)] backdrop-blur-sm transition-[background-color,opacity] hover:bg-screen focus-visible:outline-on-screen-accent disabled:cursor-default disabled:opacity-50 aria-expanded:bg-screen sm:h-8',
			// "Add note" only shows on the hovered card, on focus, or where there's no hover.
			button.mode === 'add' &&
				'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100',
			button.mode === 'add' && button.disabled && 'invisible'
		]}
	>
		{#if button.mode === 'add'}
			{@render pen()}
		{:else}
			<!-- Lines of text on a page: there's a note. -->
			<svg
				aria-hidden="true"
				viewBox="0 0 16 16"
				class="size-3.5 shrink-0"
				fill="none"
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				><path d="M3.5 2.5h9v11h-9z" stroke-linejoin="round" /><path
					d="M6 6h4M6 8.5h4M6 11h2.5"
				/></svg
			>
		{/if}
		<span aria-hidden="true">{tapped ? 'Hide note' : button.label}</span>
	</button>
</div>
<MenuPopover
	bind:this={menu}
	id="{id}-note"
	title="Note"
	anchor={trigger}
	onchange={opened}
	class="w-80"
>
	<form onsubmit={save} class="flex flex-col gap-3 p-3">
		<div class="flex flex-col gap-1.5">
			<label for="{id}-input" class="text-sm font-medium text-ink"
				>Your note on <span class="font-semibold">{item.title}</span></label
			>
			<textarea
				id="{id}-input"
				bind:value={notes}
				rows="4"
				maxlength="2000"
				aria-describedby="{id}-hint"
				class="min-h-24 w-full resize-y rounded-md border border-line-strong bg-field px-3 py-2 text-base text-ink focus-visible:border-focus sm:text-sm"
			></textarea>
			<p id="{id}-hint" class="text-xs text-muted">
				Just for you. It shows over the poster on your watchlist; leave it empty to remove it.
			</p>
		</div>
		<Notice tone="error" message={problem} />
		<div class="flex gap-2">
			<Button type="submit" busy={entry.busy}>Save note</Button>
			<Button variant="quiet" class="h-10" disabled={entry.busy} onclick={() => menu?.close()}
				>Cancel</Button
			>
		</div>
	</form>
</MenuPopover>
