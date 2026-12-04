/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Report card HTML (A4, print-ready). EVERY value from the database goes
// through esc() — no exceptions (CLAUDE.md security rule 3).

import { escapeHtml as esc } from "@/lib/helpers";
import { ordinal } from "@/lib/grading/engine";

export interface ReportCardDoc {
  language: "en" | "fr";
  school: { name: string; logoUrl?: string | null; address?: string | null; motto?: string | null };
  student: { name: string; identifier: string; className: string };
  period: { name: string; session: string };
  terms: { learner: string; unit: string; average: string; head: string; educator: string };
  scale: { name: string; scoreMax: number; pointMax: number | null };
  card: {
    subjects_count: number; total_score: number | null; average: number | null; gpa: number | null;
    position: number | null; class_size: number | null;
    attendance_present: number | null; attendance_total: number | null;
    class_teacher_comment: string | null; head_comment: string | null;
    traits: Record<string, number | string>;
    award_label: string | null; promotion_status: string | null; next_term_begins: string | null;
  };
  items: {
    course_code: string | null; course_name: string; components: Record<string, { raw: number | null; max: number; weight: number; weighted: number }>;
    score: number | null; grade: string | null; grade_point: number | null; grade_remark: string | null;
    subject_position: number | null; teacher_remark: string | null;
  }[];
  componentOrder: { code: string; name: string; weight: number }[];
  issuedOn: string;
}

const L = {
  en: {
    report: "Report card", name: "Name", id: "ID", cls: "Class", term: "Term", session: "Session",
    total: "Total", grade: "Grade", remark: "Remark", pos: "Pos.", points: "Points",
    average: "Average", overall: "Overall", position: "Position in class", attendance: "Attendance",
    present: "present", of: "of", award: "Distinction", promotion: "Promotion status",
    teacher: "Class teacher's comment", head: "Comment", traits: "Conduct & skills", next: "Next term begins",
    signature: "Signature", issued: "Issued", scale: "Grading scale",
    statuses: { promoted: "Promoted", repeated: "Repeat class", probation: "Promoted on probation", conditional: "Conditional promotion", transferred: "Transferred", graduated: "Graduated", withdrawn: "Withdrawn" } as Record<string, string>,
  },
  fr: {
    report: "Bulletin de notes", name: "Nom", id: "Matricule", cls: "Classe", term: "Période", session: "Année",
    total: "Total", grade: "Mention", remark: "Appréciation", pos: "Rang", points: "Points",
    average: "Moyenne", overall: "Général", position: "Rang dans la classe", attendance: "Assiduité",
    present: "présences", of: "sur", award: "Distinction", promotion: "Décision",
    teacher: "Appréciation du professeur principal", head: "Appréciation", traits: "Conduite & compétences", next: "Rentrée",
    signature: "Signature", issued: "Fait le", scale: "Barème",
    statuses: { promoted: "Admis(e) en classe supérieure", repeated: "Redouble", probation: "Admis(e) sous réserve", conditional: "Passage conditionnel", transferred: "Transféré(e)", graduated: "Diplômé(e)", withdrawn: "Retiré(e)" } as Record<string, string>,
  },
};

const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : Number(v).toFixed(d).replace(/\.00$/, ""));
const safeUrl = (u?: string | null) => (u && /^https:\/\//i.test(u) ? u : null);

export function buildReportCardHtml(doc: ReportCardDoc): string {
  const t = L[doc.language] ?? L.en;
  const c = doc.card;
  const showPos = c.position !== null && c.class_size !== null;
  const showSubjectPos = doc.items.some((i) => i.subject_position !== null);
  const logo = safeUrl(doc.school.logoUrl);

  const compHead = doc.componentOrder.map((k) => `<th>${esc(k.name)}<br><small>${esc(k.weight)}%</small></th>`).join("");
  const rows = doc.items.map((i) => `
    <tr>
      <td class="subj">${esc(i.course_name)}${i.course_code ? `<br><small>${esc(i.course_code)}</small>` : ""}</td>
      ${doc.componentOrder.map((k) => `<td>${esc(n(i.components?.[k.code]?.raw ?? null, 1))}</td>`).join("")}
      <td class="b">${esc(n(i.score, 1))}</td>
      <td class="b">${esc(i.grade ?? "—")}</td>
      ${doc.scale.pointMax ? `<td>${esc(n(i.grade_point, 1))}</td>` : ""}
      ${showSubjectPos ? `<td>${i.subject_position ? esc(ordinal(i.subject_position, doc.language)) : "—"}</td>` : ""}
      <td class="rmk">${esc(i.teacher_remark || i.grade_remark || "")}</td>
    </tr>`).join("");

  const traits = Object.entries(c.traits ?? {});
  const traitHtml = traits.length
    ? `<h3>${esc(t.traits)}</h3><table class="traits"><tr>${traits.map(([k, v]) => `<td><b>${esc(k.replace(/_/g, " "))}</b><br>${esc(v)}</td>`).join("")}</tr></table>`
    : "";

  return `<!DOCTYPE html><html lang="${esc(doc.language)}"><head><meta charset="utf-8">
<title>${esc(t.report)} — ${esc(doc.student.name)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #111827; font-size: 11px; margin: 0; }
  header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #1d4ed8; padding-bottom: 8px; }
  header img { width: 56px; height: 56px; object-fit: contain; }
  header h1 { font-size: 18px; margin: 0; } header p { margin: 2px 0 0; color: #4b5563; }
  h2 { font-size: 14px; text-align: center; letter-spacing: 1px; text-transform: uppercase; margin: 10px 0; }
  h3 { font-size: 12px; margin: 12px 0 4px; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px 12px; margin-bottom: 8px; }
  .meta div b { display: block; color: #6b7280; font-weight: 600; font-size: 9px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #d1d5db; padding: 4px 5px; text-align: center; vertical-align: middle; }
  th { background: #eff6ff; font-size: 10px; } th small, td small { color: #6b7280; font-weight: 400; }
  td.subj { text-align: left; } td.rmk { text-align: left; font-size: 10px; } td.b { font-weight: 700; }
  .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
  .summary div { border: 1px solid #d1d5db; border-radius: 6px; padding: 6px; text-align: center; }
  .summary b { display: block; font-size: 15px; }
  .comments { margin-top: 10px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .comments div { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px; min-height: 64px; }
  .comments i { display: block; margin-top: 18px; border-top: 1px solid #9ca3af; width: 60%; padding-top: 2px; color: #6b7280; font-style: normal; font-size: 9px; }
  table.traits td { text-align: left; }
  footer { margin-top: 12px; color: #6b7280; font-size: 9px; display: flex; justify-content: space-between; }
</style></head><body>
<header>
  ${logo ? `<img src="${esc(logo)}" alt="">` : ""}
  <div><h1>${esc(doc.school.name)}</h1>
  ${doc.school.address ? `<p>${esc(doc.school.address)}</p>` : ""}${doc.school.motto ? `<p><i>${esc(doc.school.motto)}</i></p>` : ""}</div>
</header>
<h2>${esc(t.report)}</h2>
<div class="meta">
  <div><b>${esc(t.name)}</b>${esc(doc.student.name)}</div>
  <div><b>${esc(t.id)}</b>${esc(doc.student.identifier)}</div>
  <div><b>${esc(t.cls)}</b>${esc(doc.student.className)}</div>
  <div><b>${esc(t.term)}</b>${esc(doc.period.name)} · ${esc(doc.period.session)}</div>
</div>
<table>
  <thead><tr><th style="text-align:left">${esc(doc.terms.unit)}</th>${compHead}<th>${esc(t.total)}<br><small>/${esc(doc.scale.scoreMax)}</small></th><th>${esc(t.grade)}</th>${doc.scale.pointMax ? `<th>${esc(t.points)}</th>` : ""}${showSubjectPos ? `<th>${esc(t.pos)}</th>` : ""}<th>${esc(t.remark)}</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
<div class="summary">
  <div>${esc(t.total)}<b>${esc(n(c.total_score, 1))}</b></div>
  <div>${esc(doc.terms.average)}<b>${esc(n(c.average))}</b>${c.gpa !== null && doc.scale.pointMax ? `<small>GPA ${esc(n(c.gpa))} / ${esc(doc.scale.pointMax)}</small>` : ""}</div>
  <div>${esc(showPos ? t.position : t.attendance)}<b>${showPos
      ? `${esc(ordinal(c.position as number, doc.language))} ${esc(t.of)} ${esc(c.class_size)}`
      : c.attendance_total ? `${esc(c.attendance_present ?? 0)}/${esc(c.attendance_total)}` : "—"}</b></div>
  <div>${esc(c.award_label ? t.award : t.promotion)}<b>${esc(c.award_label || (c.promotion_status ? (t.statuses[c.promotion_status] ?? c.promotion_status) : "—"))}</b></div>
</div>
${showPos && c.attendance_total ? `<p>${esc(t.attendance)}: ${esc(c.attendance_present ?? 0)} ${esc(t.present)} ${esc(t.of)} ${esc(c.attendance_total)}</p>` : ""}
${c.award_label && c.promotion_status ? `<p><b>${esc(t.promotion)}:</b> ${esc(t.statuses[c.promotion_status] ?? c.promotion_status)}</p>` : ""}
${traitHtml}
<div class="comments">
  <div><b>${esc(t.teacher)}</b><p>${esc(c.class_teacher_comment || "")}</p><i>${esc(t.signature)}</i></div>
  <div><b>${esc(t.head)} — ${esc(doc.terms.head)}</b><p>${esc(c.head_comment || "")}</p><i>${esc(t.signature)}</i></div>
</div>
<footer>
  <span>${esc(t.scale)}: ${esc(doc.scale.name)}${c.next_term_begins ? ` · ${esc(t.next)}: ${esc(c.next_term_begins)}` : ""}</span>
  <span>${esc(t.issued)} ${esc(doc.issuedOn)} · GMIS</span>
</footer>
</body></html>`;
}
