import type { LucideIcon } from 'lucide-react';

export interface MobileNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  onSelect: () => void;
}

interface MobileBottomNavProps {
  items: MobileNavItem[];
  activeId?: string;
  ariaLabel?: string;
}

export function MobileBottomNav({
  items,
  activeId,
  ariaLabel = 'Navigasi utama',
}: MobileBottomNavProps) {
  const visibleItems = items.slice(0, 5);
  const gridClass =
    visibleItems.length === 3
      ? 'grid-cols-3'
      : visibleItems.length === 4
      ? 'grid-cols-4'
      : 'grid-cols-5';

  return (
    <nav
      aria-label={ariaLabel}
      className="simak-nav fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 bg-white/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_18px_rgba(15,23,42,0.08)] backdrop-blur-lg md:hidden"
    >
      <div className={`mx-auto grid max-w-lg gap-1 ${gridClass}`}>
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onSelect}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
                active ? 'bg-blue-50 text-blue-700' : 'text-slate-500 active:bg-slate-100'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="max-w-full truncate">{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="absolute right-2 top-1 min-w-4 rounded-full bg-rose-600 px-1 text-[9px] leading-4 text-white">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
