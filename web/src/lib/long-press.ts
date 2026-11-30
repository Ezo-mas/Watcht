/** Additional touch shortcut; visible card controls remain the keyboard/tap path. */
export function longPress(show: () => void) {
	return (node: HTMLElement) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let pointer: number | undefined;
		let startX = 0;
		let startY = 0;
		let held = false;
		function cancel() {
			clearTimeout(timer);
			timer = undefined;
			pointer = undefined;
		}
		function down(event: PointerEvent) {
			cancel();
			held = false;
			if (
				(event.pointerType !== 'touch' && event.pointerType !== 'pen') ||
				!event.isPrimary ||
				event.button !== 0
			)
				return;
			if ((event.target as Element).closest('button,input,textarea,select,[role="button"]')) return;
			pointer = event.pointerId;
			startX = event.clientX;
			startY = event.clientY;
			timer = setTimeout(() => {
				held = true;
				cancel();
				show();
			}, 550);
		}
		function move(event: PointerEvent) {
			if (
				event.pointerId === pointer &&
				Math.hypot(event.clientX - startX, event.clientY - startY) > 10
			)
				cancel();
		}
		function click(event: MouseEvent) {
			if (!held) return;
			held = false;
			event.preventDefault();
			event.stopImmediatePropagation();
		}
		function context(event: Event) {
			if (held || timer !== undefined) event.preventDefault();
		}
		node.addEventListener('pointerdown', down);
		node.addEventListener('pointermove', move);
		node.addEventListener('pointerup', cancel);
		node.addEventListener('pointercancel', cancel);
		node.addEventListener('pointerleave', cancel);
		node.addEventListener('click', click, true);
		node.addEventListener('contextmenu', context);
		node.ownerDocument.addEventListener('scroll', cancel, { capture: true, passive: true });
		return () => {
			cancel();
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointermove', move);
			node.removeEventListener('pointerup', cancel);
			node.removeEventListener('pointercancel', cancel);
			node.removeEventListener('pointerleave', cancel);
			node.removeEventListener('click', click, true);
			node.removeEventListener('contextmenu', context);
			node.ownerDocument.removeEventListener('scroll', cancel, true);
		};
	};
}
