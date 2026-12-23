import { useEffect, useState } from 'react';

type Theme = 'system' | 'light' | 'dark';
const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Theme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('shelf-theme') as Theme) ?? 'system');
  useEffect(() => {
    localStorage.setItem('shelf-theme', theme);
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);
  return (
    <button className="theme" onClick={() => setTheme(NEXT[theme])} title={`Appearance: ${LABEL[theme]}`} aria-label={`Appearance: ${LABEL[theme]}`}>
      <span className={`theme-icon theme-${theme}`} aria-hidden="true" />
      <span className="theme-label">{LABEL[theme]}</span>
    </button>
  );
}
