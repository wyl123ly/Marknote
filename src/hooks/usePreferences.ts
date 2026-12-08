import { useCallback, useEffect, useState } from 'react';
import type { ThemeName } from '../types';

export type Preferences = {
  theme: ThemeName;
  sidebarOpen: boolean;
  outlineOpen: boolean;
  focusMode: boolean;
};

const DEFAULTS: Preferences = {
  theme: 'light',
  sidebarOpen: true,
  outlineOpen: true,
  focusMode: false,
};

const KEYS: Record<keyof Preferences, string> = {
  theme: 'marknote:theme',
  sidebarOpen: 'marknote:sidebar',
  outlineOpen: 'marknote:outline',
  focusMode: 'marknote:focus',
};

function read(): Preferences {
  const prefs = { ...DEFAULTS };
  for (const key of Object.keys(KEYS) as (keyof Preferences)[]) {
    const raw = localStorage.getItem(KEYS[key]);
    if (raw === null) continue;
    if (key === 'theme') {
      prefs.theme = raw === 'dark' || raw === 'newsprint' ? raw : 'light';
    } else {
      prefs[key] = raw === 'true';
    }
  }
  return prefs;
}

function persist(prefs: Preferences): void {
  for (const key of Object.keys(KEYS) as (keyof Preferences)[]) {
    localStorage.setItem(KEYS[key], String(prefs[key]));
  }
}

/** 界面偏好：全部落在 localStorage，改动即持久化 */
export function usePreferences() {
  const [prefs, setPrefs] = useState<Preferences>(read);

  useEffect(() => {
    persist(prefs);
  }, [prefs]);

  const update = useCallback((patch: Partial<Preferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggle = useCallback((key: keyof Preferences) => {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return { prefs, update, toggle };
}
