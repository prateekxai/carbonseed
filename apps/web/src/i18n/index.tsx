import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Lang } from '../config/site';
import { en, type Dict } from './en';
import { hi } from './hi';

export const DICTS: Record<Lang, Dict> = { en, hi };
const STORAGE_KEY = 'cs_lang';

interface I18nValue {
  lang: Lang;
  t: Dict;
  setLang: (l: Lang) => void;
  toggle: () => void;
}

const I18nContext = createContext<I18nValue | null>(null);

function readStored(): Lang | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === 'hi' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Language provider. Always renders English first (matches the prerendered HTML, so hydration is clean),
 * then switches to the language saved in localStorage after mount.
 */
export function I18nProvider({ children, initial = 'en' }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(initial);

  useEffect(() => {
    const stored = readStored();
    if (stored && stored !== lang) setLangState(stored);
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* private mode: language just won't persist */
    }
  }, []);

  const value = useMemo<I18nValue>(
    () => ({ lang, t: DICTS[lang], setLang, toggle: () => setLang(lang === 'en' ? 'hi' : 'en') }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const v = useContext(I18nContext);
  if (!v) throw new Error('useI18n must be used inside I18nProvider');
  return v;
}

/** Pick the current-language string from a { en, hi } record (used by config files). */
export function useL() {
  const { lang } = useI18n();
  return (r: Record<Lang, string>) => r[lang];
}
