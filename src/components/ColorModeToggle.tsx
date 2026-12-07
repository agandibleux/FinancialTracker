import { Moon, Sun } from 'lucide-react';
import { useColorMode } from '../lib/colorMode';

/** Light/dark switch. `onDark` styles it for the dark sidebar. */
export function ColorModeToggle({ onDark = false, className = '' }: { onDark?: boolean; className?: string }) {
  const { mode, toggle } = useColorMode();
  const dark = mode === 'dark';
  return (
    <button type="button" onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition hover:rotate-12 ${onDark ? 'text-[#a9bdb1] hover:bg-white/10 hover:text-[#f6f1e4]' : 'text-slate-500 hover:bg-slate-200/60 hover:text-slate-900'} ${className}`}>
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}
