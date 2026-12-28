import type { PointerEvent } from 'react';

function resetTilt(event: PointerEvent<HTMLDivElement>) {
  event.currentTarget.style.removeProperty('--tilt-x');
  event.currentTarget.style.removeProperty('--tilt-y');
}

export function tiltHandlers(strength = 1) {
  function followPointer(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const panel = event.currentTarget;
    const bounds = panel.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    const angle = strength * (event.pointerType === 'touch' ? 5 : 7);
    panel.style.setProperty('--tilt-x', `${-y * angle}deg`);
    panel.style.setProperty('--tilt-y', `${x * angle}deg`);
  }

  return {
    onPointerDown: followPointer,
    onPointerMove: followPointer,
    onPointerLeave: resetTilt,
    onPointerCancel: resetTilt,
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerType !== 'mouse') resetTilt(event);
    },
  };
}
