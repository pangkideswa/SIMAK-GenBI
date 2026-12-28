import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark';
const key = 'simak-ui-theme';

export function useSimakTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return localStorage.getItem(key) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  function changeTheme(next: Theme) {
    setTheme(next);
    try { localStorage.setItem(key, next); } catch { /* Storage may be unavailable. */ }
  }
  return [theme, changeTheme] as const;
}

export function ThemeToggle({ theme, onChange }: { theme: Theme; onChange: (next: Theme) => void }) {
  const dark = theme === 'dark';
  const label = dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap';
  return (
    <button type="button" aria-label={label} title={label} onClick={() => onChange(dark ? 'light' : 'dark')}
      className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl border border-white/25 bg-white/10 text-white hover:bg-white/20">
      {dark ? <Sun size={17} className="text-amber-300" /> : <Moon size={17} />}
    </button>
  );
}
