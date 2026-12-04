/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Phase 2 — International formatters for currency, dates, numbers.
 *
 * All functions are pure (no React hooks) and accept an optional
 * InstitutionLocaleConfig object so they work in both React components
 * and non-React contexts (workers, Edge Functions, tests).
 *
 * Fallbacks:
 *   currencyCode  → 'NGN'
 *   locale        → 'en-NG'
 *   timezone      → 'Africa/Lagos'
 *   minorUnits    → 2
 *   dateFormat    → 'dd/mm/yyyy'
 */

export interface InstitutionLocaleConfig {
  /** ISO 4217 currency code, e.g. 'NGN', 'USD', 'XOF', 'GBP' */
  currencyCode?: string | null;
  /** BCP-47 locale tag, e.g. 'en-NG', 'fr-BJ', 'en-US' */
  locale?: string | null;
  /** IANA timezone, e.g. 'Africa/Lagos', 'America/New_York' */
  timezone?: string | null;
  /** Number of decimal / minor units for the currency (0, 2, or 3) */
  currencyMinorUnits?: number | null;
  /** Display date format preference: 'dd/mm/yyyy' | 'mm/dd/yyyy' | 'yyyy-mm-dd' */
  dateFormat?: string | null;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const DEFAULT_CURRENCY = 'NGN';
const DEFAULT_LOCALE = 'en-NG';
const DEFAULT_TZ = 'Africa/Lagos';
const DEFAULT_MINOR_UNITS = 2;

// ─── Active institution config ───────────────────────────────────────────────
// TenantContext registers the current school's locale config here so formatters
// called without an explicit cfg (and legacy helpers) follow the institution.

let activeConfig: InstitutionLocaleConfig | null = null;

export function setActiveLocaleConfig(cfg: InstitutionLocaleConfig | null): void {
  activeConfig = cfg;
}

export function getActiveLocaleConfig(): InstitutionLocaleConfig | null {
  return activeConfig;
}

function pick(cfg?: InstitutionLocaleConfig | null): InstitutionLocaleConfig | null {
  return cfg ?? activeConfig;
}

function resolveLocale(cfg?: InstitutionLocaleConfig | null): string {
  return pick(cfg)?.locale || DEFAULT_LOCALE;
}

function resolveCurrency(cfg?: InstitutionLocaleConfig | null): string {
  return pick(cfg)?.currencyCode || DEFAULT_CURRENCY;
}

function resolveMinorUnits(cfg?: InstitutionLocaleConfig | null): number {
  const c = pick(cfg);
  if (c?.currencyMinorUnits !== undefined && c?.currencyMinorUnits !== null) {
    return c.currencyMinorUnits;
  }
  // Known zero-decimal currencies
  const zeroDecimal = ['JPY', 'KRW', 'VND', 'CLP', 'BIF', 'DJF', 'GNF', 'ISK', 'KMF', 'MGA', 'PYG', 'RWF', 'UGX', 'VUV', 'XAF', 'XOF', 'XPF'];
  const code = resolveCurrency(cfg).toUpperCase();
  if (zeroDecimal.includes(code)) return 0;
  // Three-decimal currencies
  const threeDecimal = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];
  if (threeDecimal.includes(code)) return 3;
  return DEFAULT_MINOR_UNITS;
}

function resolveTimezone(cfg?: InstitutionLocaleConfig | null): string {
  return pick(cfg)?.timezone || DEFAULT_TZ;
}

// ─── Minor-unit helpers ───────────────────────────────────────────────────────

/**
 * Convert a major-unit amount (e.g. 1500.00) to minor units (e.g. 150000 kobo).
 * Pass `minorUnits = 0` for currencies like XOF/JPY.
 */
export function toMinorUnits(majorAmount: number, minorUnits: number): number {
  if (minorUnits === 0) return Math.round(majorAmount);
  return Math.round(majorAmount * Math.pow(10, minorUnits));
}

/**
 * Convert minor-unit amount (e.g. 150000 kobo) to major units (e.g. 1500.00 NGN).
 */
export function fromMinorUnits(minorAmount: number, minorUnits: number): number {
  if (minorUnits === 0) return minorAmount;
  return minorAmount / Math.pow(10, minorUnits);
}

// ─── Currency ────────────────────────────────────────────────────────────────

/**
 * Format a numeric amount as a localised currency string.
 *
 * @example
 * formatCurrency(150000, { currencyCode: 'NGN', locale: 'en-NG' })
 * // → "₦150,000.00"
 *
 * formatCurrency(5000, { currencyCode: 'XOF', locale: 'fr-BJ', currencyMinorUnits: 0 })
 * // → "5 000 F CFA"  (locale-dependent)
 */
export function formatCurrency(
  amount: number,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const locale = resolveLocale(cfg);
  const currency = resolveCurrency(cfg);
  const minorUnits = resolveMinorUnits(cfg);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: minorUnits,
      maximumFractionDigits: minorUnits,
    }).format(amount);
  } catch {
    // Fallback: plain number with currency code prefix
    return `${currency} ${amount.toFixed(minorUnits)}`;
  }
}

/**
 * Convenience: format an amount stored in minor units (kobo, cents, etc.)
 * and display as major-unit currency.
 */
export function formatCurrencyFromMinor(
  minorAmount: number,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const minorUnits = resolveMinorUnits(cfg);
  return formatCurrency(fromMinorUnits(minorAmount, minorUnits), cfg);
}

// ─── Dates ───────────────────────────────────────────────────────────────────

type DateInput = Date | string | number | null | undefined;

function toDate(value: DateInput): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Format a date value according to the institution's locale and timezone.
 *
 * @example
 * formatDate('2026-01-15', { locale: 'en-NG', timezone: 'Africa/Lagos' })
 * // → "15/01/2026"
 *
 * formatDate('2026-01-15', { locale: 'fr-BJ', timezone: 'Africa/Porto-Novo' })
 * // → "15/01/2026"
 */
export function formatDate(
  value: DateInput,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const d = toDate(value);
  if (!d) return '';
  const locale = resolveLocale(cfg);
  const timeZone = resolveTimezone(cfg);
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone,
    }).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

/**
 * Format a date as a long, human-readable string.
 *
 * @example
 * formatDateLong('2026-01-15', { locale: 'en-NG' })
 * // → "15 January 2026"
 */
export function formatDateLong(
  value: DateInput,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const d = toDate(value);
  if (!d) return '';
  const locale = resolveLocale(cfg);
  const timeZone = resolveTimezone(cfg);
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone,
    }).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

/**
 * Format a time value.
 *
 * @example
 * formatTime('2026-01-15T14:30:00Z', { locale: 'en-NG', timezone: 'Africa/Lagos' })
 * // → "3:30 PM"
 */
export function formatTime(
  value: DateInput,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const d = toDate(value);
  if (!d) return '';
  const locale = resolveLocale(cfg);
  const timeZone = resolveTimezone(cfg);
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    }).format(d);
  } catch {
    return d.toLocaleTimeString();
  }
}

/**
 * Format a full date + time.
 */
export function formatDateTime(
  value: DateInput,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const d = toDate(value);
  if (!d) return '';
  const locale = resolveLocale(cfg);
  const timeZone = resolveTimezone(cfg);
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/**
 * Format a relative date span typical for academic periods.
 *
 * @example
 * formatAcademicDateRange('2026-09-01', '2027-06-30', { locale: 'en-NG' })
 * // → "Sep 2026 – Jun 2027"
 */
export function formatAcademicDateRange(
  start: DateInput,
  end: DateInput,
  cfg?: InstitutionLocaleConfig | null,
): string {
  const s = toDate(start);
  const e = toDate(end);
  const locale = resolveLocale(cfg);
  const timeZone = resolveTimezone(cfg);
  const fmt = (d: Date) => {
    try {
      return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone }).format(d);
    } catch {
      return d.toLocaleDateString();
    }
  };
  if (s && e) return `${fmt(s)} – ${fmt(e)}`;
  if (s) return fmt(s);
  if (e) return fmt(e);
  return '';
}

// ─── Numbers ─────────────────────────────────────────────────────────────────

/**
 * Format a plain number with locale-appropriate grouping/decimal separators.
 */
export function formatNumber(
  value: number,
  cfg?: InstitutionLocaleConfig | null,
  options?: Intl.NumberFormatOptions,
): string {
  const locale = resolveLocale(cfg);
  try {
    return new Intl.NumberFormat(locale, options).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Format a percentage value.
 *
 * @example formatPercent(0.875, cfg) → "87.5%"
 */
export function formatPercent(
  value: number,
  cfg?: InstitutionLocaleConfig | null,
  fractionDigits = 1,
): string {
  return formatNumber(value, cfg, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

// ─── Legacy compatibility shims ───────────────────────────────────────────────

/**
 * @deprecated Use formatCurrency() with an InstitutionLocaleConfig instead.
 * Kept for backwards-compat with existing NGN-only callsites.
 */
export function formatMoney(amount: number): string {
  return formatCurrency(amount, { currencyCode: 'NGN', locale: 'en-NG', currencyMinorUnits: 2 });
}
