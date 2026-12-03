/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Phase 2 — Localisation provider and useT() hook.
 *
 * Usage:
 *   // Wrap at root level (already done in _layout.tsx after this change)
 *   <LocalizationProvider language="fr">
 *     {children}
 *   </LocalizationProvider>
 *
 *   // Inside any component
 *   const { t, language } = useT();
 *   t('auth.sign_in')                     → "Se connecter"
 *   t('student.total', { count: 42 })     → "42 étudiants"
 */

import React, {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import { en, type TranslationKey, type Translations } from './en';
import { fr } from './fr';

// ─── Supported languages ─────────────────────────────────────────────────────

export type SupportedLanguage = 'en' | 'fr';

const DICTIONARIES: Record<SupportedLanguage, Translations> = {
  en: en as unknown as Translations,
  fr,
};

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  fr: 'Français',
};

export function isSupportedLanguage(lang: string | null | undefined): lang is SupportedLanguage {
  return lang === 'en' || lang === 'fr';
}

/** Resolve a raw language string (may be a BCP-47 tag) to a supported language. */
export function resolveLanguage(lang: string | null | undefined): SupportedLanguage {
  if (!lang) return 'en';
  const base = lang.split('-')[0].toLowerCase();
  if (isSupportedLanguage(base)) return base;
  return 'en';
}

// ─── Interpolation ───────────────────────────────────────────────────────────

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = params[key];
    return val !== undefined ? String(val) : `{{${key}}}`;
  });
}

// ─── Context ─────────────────────────────────────────────────────────────────

interface LocalizationContextValue {
  language: SupportedLanguage;
  t: (key: TranslationKey | string, params?: Record<string, string | number>) => string;
  changeLanguage: (lang: SupportedLanguage) => void;
}

const LocalizationContext = createContext<LocalizationContextValue>({
  language: 'en',
  t: (key) => key as string,
  changeLanguage: () => undefined,
});

// ─── Provider ────────────────────────────────────────────────────────────────

interface LocalizationProviderProps {
  /** Initial language; can come from org_settings.default_language */
  language?: string | null;
  children: ReactNode;
}

export function LocalizationProvider({ language: initialLang, children }: LocalizationProviderProps) {
  const [language, setLanguage] = React.useState<SupportedLanguage>(() =>
    resolveLanguage(initialLang),
  );

  // Update when prop changes (e.g. tenant config loads after mount)
  React.useEffect(() => {
    if (initialLang) {
      setLanguage(resolveLanguage(initialLang));
    }
  }, [initialLang]);

  const dict = useMemo(() => DICTIONARIES[language] ?? (en as unknown as Translations), [language]);

  const t = useMemo(
    () =>
      (key: TranslationKey | string, params?: Record<string, string | number>): string => {
        const raw = dict[key] ?? (en as unknown as Translations)[key] ?? (key as string);
        return interpolate(raw, params);
      },
    [dict],
  );

  const value = useMemo<LocalizationContextValue>(
    () => ({ language, t, changeLanguage: setLanguage }),
    [language, t],
  );

  return (
    <LocalizationContext.Provider value={value}>
      {children}
    </LocalizationContext.Provider>
  );
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Access the current translation function and language.
 *
 * @example
 * const { t } = useT();
 * t('common.loading')           // "Loading…" or "Chargement…"
 * t('student.total', { count: 5 }) // "5 students"
 */
export function useT(): LocalizationContextValue {
  return useContext(LocalizationContext);
}

// ─── Re-exports for convenience ───────────────────────────────────────────────

export type { TranslationKey, Translations };
export { en, fr };
