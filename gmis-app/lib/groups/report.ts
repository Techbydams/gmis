/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Printable group report (web print dialog / PDF + share on iOS and
// Android via outputDocument). Every value goes through escapeHtml.

import { escapeHtml } from "@/lib/helpers";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { rate, totalsOf, type GroupSummary } from "./api";

type T = (key: string, params?: Record<string, string | number>) => string;

const pct = (v: number | null, t: T) => (v == null ? t("group.not_recorded") : `${v}%`);

export function buildGroupReportHtml(summary: GroupSummary, t: T, locale?: string | null): string {
  const totals = totalsOf(summary.schools);
  const now = formatDateTime(new Date(), { locale: locale ?? undefined });
  const money = (amount: number, currency: string) => formatCurrency(amount, { currencyCode: currency, locale: locale ?? undefined });

  const feeRows = totals.fees.map((f) => `<tr><td>${escapeHtml(f.currency_code)}</td>
    <td class="n">${escapeHtml(money(f.collected_30d, f.currency_code))}</td>
    <td class="n">${escapeHtml(money(f.collected_365d, f.currency_code))}</td></tr>`).join("");

  const schoolRows = summary.schools.map((s) => {
    const m = s.metrics ?? {};
    const fees = (m.fees ?? []).map((f) => money(f.collected_365d, f.currency_code)).join(" · ") || "—";
    const r = m.results_365d;
    return `<tr>
      <td>${escapeHtml(s.name)}${s.status !== "ok" ? ` <span class="warn">(${escapeHtml(t("group.unavailable"))})</span>` : ""}</td>
      <td class="n">${escapeHtml(m.students?.active ?? 0)}</td>
      <td class="n">${escapeHtml(m.staff?.active ?? 0)}</td>
      <td class="n">${escapeHtml(pct(rate(m.attendance_30d?.present ?? 0, m.attendance_30d?.marked ?? 0), t))}</td>
      <td class="n">${escapeHtml(pct(rate(r?.passed ?? 0, r?.graded ?? 0), t))}</td>
      <td class="n">${escapeHtml(fees)}</td></tr>`;
  }).join("");

  const avg = totals.results.scored > 0 ? Math.round((totals.results.weightedScore / totals.results.scored) * 10) / 10 : null;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(t("group.report_title", { group: summary.group.name }))}</title>
<style>
  body{font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;margin:32px;font-size:12px}
  h1{font-size:20px;margin:0 0 4px} h2{font-size:14px;margin:24px 0 8px}
  .muted{color:#64748b} .warn{color:#b45309;font-size:11px}
  .kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:16px}
  .kpi{border:1px solid #e2e8f0;border-radius:8px;padding:10px} .kpi b{display:block;font-size:18px;margin-top:4px}
  table{width:100%;border-collapse:collapse} th,td{border-bottom:1px solid #e2e8f0;padding:6px 4px;text-align:left}
  th{font-size:11px;color:#475569;text-transform:uppercase;letter-spacing:.04em} .n{text-align:right}
</style></head><body>
<h1>${escapeHtml(t("group.report_title", { group: summary.group.name }))}</h1>
<div class="muted">${escapeHtml(t("group.report_generated", { time: now }))} · ${escapeHtml(t("group.schools_count", { n: summary.schools.length }))}</div>
<div class="kpis">
  <div class="kpi">${escapeHtml(t("group.kpi.learners"))}<b>${escapeHtml(totals.learners)}</b></div>
  <div class="kpi">${escapeHtml(t("group.kpi.staff"))}<b>${escapeHtml(totals.staff)}</b></div>
  <div class="kpi">${escapeHtml(t("group.kpi.attendance"))}<b>${escapeHtml(pct(rate(totals.attendance.present, totals.attendance.marked), t))}</b></div>
  <div class="kpi">${escapeHtml(t("group.kpi.staff_attendance"))}<b>${escapeHtml(pct(rate(totals.staffAttendance.present, totals.staffAttendance.marked), t))}</b></div>
  <div class="kpi">${escapeHtml(t("group.kpi.pass_rate"))}<b>${escapeHtml(pct(rate(totals.results.passed, totals.results.graded), t))}</b></div>
  <div class="kpi">${escapeHtml(t("group.kpi.average"))}<b>${escapeHtml(avg == null ? t("group.not_recorded") : `${avg}%`)}</b></div>
</div>
<h2>${escapeHtml(t("group.fees_title"))}</h2>
${totals.fees.length ? `<table><tr><th></th><th class="n">${escapeHtml(t("group.fees_30d"))}</th><th class="n">${escapeHtml(t("group.fees_365d"))}</th></tr>${feeRows}</table>
<div class="muted">${escapeHtml(t("group.fees_note"))}</div>` : `<div class="muted">${escapeHtml(t("group.fees_none"))}</div>`}
<h2>${escapeHtml(t("group.schools_title"))}</h2>
<table><tr><th>${escapeHtml(t("group.col.school"))}</th><th class="n">${escapeHtml(t("group.col.learners"))}</th>
<th class="n">${escapeHtml(t("group.col.staff"))}</th><th class="n">${escapeHtml(t("group.col.attendance"))}</th>
<th class="n">${escapeHtml(t("group.col.pass_rate"))}</th><th class="n">${escapeHtml(t("group.col.fees_365d"))}</th></tr>${schoolRows}</table>
<p class="muted">GMIS · gmis.app</p>
</body></html>`;
}
