import {
  createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode,
} from 'react';

type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';

const preferenceKey = 'erpx-theme';
const darkMediaQuery = '(prefers-color-scheme: dark)';

interface ThemeContextType {
  theme: Theme;
  preference: ThemePreference;
  toggleTheme: () => void;
  setTheme: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(preferenceKey);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // The appearance still works when browser storage is unavailable.
  }
  return 'system';
}

function readSystemTheme(): Theme {
  return window.matchMedia?.(darkMediaQuery).matches ? 'dark' : 'light';
}

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia?.(darkMediaQuery);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference);
  const systemTheme = useSyncExternalStore(subscribeToSystemTheme, readSystemTheme);
  const theme = preference === 'system' ? systemTheme : preference;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    root.style.colorScheme = theme;
  }, [theme]);

  const setTheme = (next: ThemePreference) => {
    setPreference(next);
    try {
      localStorage.setItem(preferenceKey, next);
    } catch {
      // Keep the selection for the current session.
    }
  };

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');

  return (
    <ThemeContext.Provider value={{ theme, preference, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
