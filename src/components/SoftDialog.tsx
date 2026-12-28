import { useEffect, useRef, type ReactNode } from 'react';
import './SoftUI.css';

interface SoftDialogProps {
  label: string;
  className: string;
  children: ReactNode;
  printable?: boolean;
}

export function SoftDialog({ label, className, children, printable }: SoftDialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!dialog.contains(previous)) dialog.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      className={`soft-dialog ${printable ? 'soft-print' : ''} ${className}`}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        const dialog = event.currentTarget;
        if (event.key === 'Escape') {
          event.stopPropagation();
          dialog.querySelector<HTMLButtonElement>('[data-dismiss]')?.click();
        }
        if (event.key !== 'Tab') return;
        const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
          'button, input, select, textarea, a[href], [tabindex]'
        )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first || document.activeElement === dialog ||
            document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >
      {children}
    </div>
  );
}
