/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useMemo } from "react";
import { useTenant } from "@/context/TenantContext";
import {
  formatCurrency, formatCurrencyFromMinor, formatDate, formatDateLong,
  formatDateTime, formatTime, formatNumber, formatPercent,
  type InstitutionLocaleConfig,
} from "@/lib/formatters";

/** Currency / date / number formatting bound to the current institution. */
export function useInstitutionFormat() {
  const { tenant } = useTenant();
  const c = tenant?.config;

  return useMemo(() => {
    const cfg: InstitutionLocaleConfig = {
      currencyCode:       c?.currencyCode,
      currencyMinorUnits: c?.currencyMinorUnits,
      locale:             c?.locale,
      timezone:           c?.timezone,
      dateFormat:         c?.dateFormat,
    };
    return {
      config:        cfg,
      money:         (major: number) => formatCurrency(major, cfg),
      moneyMinor:    (minor: number) => formatCurrencyFromMinor(minor, cfg),
      date:          (v: Date | string | number | null | undefined) => formatDate(v, cfg),
      dateLong:      (v: Date | string | number | null | undefined) => formatDateLong(v, cfg),
      dateTime:      (v: Date | string | number | null | undefined) => formatDateTime(v, cfg),
      time:          (v: Date | string | number | null | undefined) => formatTime(v, cfg),
      number:        (v: number, opts?: Intl.NumberFormatOptions) => formatNumber(v, cfg, opts),
      percent:       (v: number, digits = 1) => formatPercent(v, cfg, digits),
    };
  }, [c?.currencyCode, c?.currencyMinorUnits, c?.locale, c?.timezone, c?.dateFormat]);
}
