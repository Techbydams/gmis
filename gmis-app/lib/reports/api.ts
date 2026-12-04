/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Report cards (migration 0008): loading, RPC wrappers and printable documents.

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildReportCardHtml, type ReportCardDoc } from "@/lib/print/reportCard";
import { formatDate } from "@/lib/formatters";
import type { Terms } from "@/lib/terminology";

export interface ReportCardRow {
  id: string; student_id: string; period_id: string; class_section_id: string | null; grading_scale_id: string | null;
  subjects_count: number; total_score: number | null; average: number | null; gpa: number | null;
  position: number | null; class_size: number | null; attendance_present: number | null; attendance_total: number | null;
  class_teacher_comment: string | null; head_comment: string | null; traits: Record<string, number | string>;
  award_label: string | null; promotion_status: string | null; next_term_begins: string | null;
  status: "draft" | "published"; published_at: string | null;
  students?: { first_name: string | null; last_name: string | null; admission_number: string | null; matric_number: string | null } | null;
}

export interface ReportItemRow {
  id: string; report_card_id: string; course_id: string | null; course_code: string | null; course_name: string;
  credit_units: number | null; components: Record<string, { raw: number | null; max: number; weight: number; weighted: number }>;
  score: number | null; max_possible: number | null; grade: string | null; grade_point: number | null; grade_remark: string | null;
  is_pass: boolean | null; subject_position: number | null; teacher_remark: string | null; sort_order: number;
}

const CARD_COLS = "id, student_id, period_id, class_section_id, grading_scale_id, subjects_count, total_score, average, gpa, position, class_size, attendance_present, attendance_total, class_teacher_comment, head_comment, traits, award_label, promotion_status, next_term_begins, status, published_at";

export const studentName = (c: ReportCardRow) => `${c.students?.first_name ?? ""} ${c.students?.last_name ?? ""}`.trim() || "—";

export async function loadSectionCards(db: SupabaseClient, sectionId: string, periodId: string): Promise<ReportCardRow[]> {
  const { data, error } = await db.from("report_cards")
    .select(`${CARD_COLS}, students(first_name, last_name, admission_number, matric_number)`)
    .eq("class_section_id", sectionId).eq("period_id", periodId);
  if (error) throw error;
  return ((data ?? []) as any[]).sort((a, b) => studentName(a).localeCompare(studentName(b)));
}

export async function loadStudentCards(db: SupabaseClient, studentId: string): Promise<(ReportCardRow & { periodLabel: string })[]> {
  const { data, error } = await db.from("report_cards")
    .select(`${CARD_COLS}, semesters(name, start_date, academic_sessions(name))`)
    .eq("student_id", studentId).eq("status", "published")
    .order("published_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as any[]).map((c) => ({ ...c, periodLabel: `${c.semesters?.name ?? ""} · ${c.semesters?.academic_sessions?.name ?? ""}` }));
}

export async function generateCards(db: SupabaseClient, sectionId: string, periodId: string) {
  const { data, error } = await db.rpc("generate_report_cards", { p_section_id: sectionId, p_period_id: periodId });
  if (error) throw error;
  return data as { generated: number; skipped_published: number; ranked: boolean };
}

export async function publishCards(db: SupabaseClient, sectionId: string, periodId: string, publish = true) {
  const { error } = await db.rpc("publish_report_cards", { p_section_id: sectionId, p_period_id: periodId, p_publish: publish });
  if (error) throw error;
}

export async function updateCard(db: SupabaseClient, cardId: string, patch: {
  classTeacherComment?: string | null; headComment?: string | null; traits?: Record<string, number | string> | null; nextTermBegins?: string | null;
}) {
  const { error } = await db.rpc("update_report_card", {
    p_card_id: cardId,
    p_class_teacher_comment: patch.classTeacherComment ?? null,
    p_head_comment: patch.headComment ?? null,
    p_traits: patch.traits ?? null,
    p_next_term_begins: patch.nextTermBegins || null,
  });
  if (error) throw error;
}

/** Everything needed to print one card (HTML). */
export async function buildCardHtml(
  db: SupabaseClient, cardId: string,
  ctx: { language: "en" | "fr"; terms: Terms; schoolName: string; schoolLogo?: string | null },
): Promise<string> {
  const [cardRes, itemsRes, settings] = await Promise.all([
    db.from("report_cards").select(`${CARD_COLS}, students(first_name, last_name, admission_number, matric_number), class_sections(name), semesters(name, academic_sessions(name)), grading_scales(name, score_max, point_max)`).eq("id", cardId).single(),
    db.from("report_card_items").select("*").eq("report_card_id", cardId).order("sort_order"),
    db.from("org_settings_public").select("school_name, school_logo, school_address").limit(1).maybeSingle(),
  ]);
  if (cardRes.error) throw cardRes.error;
  const c = cardRes.data as any;
  const items = (itemsRes.data ?? []) as ReportItemRow[];

  // Component columns: union of breakdown keys, ordered as first seen.
  const order: { code: string; name: string; weight: number }[] = [];
  for (const it of items) {
    for (const [code, v] of Object.entries(it.components ?? {})) {
      if (!order.some((o) => o.code === code)) {
        order.push({ code, name: code.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()), weight: Number(v?.weight ?? 0) });
      }
    }
  }
  const s = (settings.data ?? {}) as { school_name?: string; school_logo?: string; school_address?: string };

  const doc: ReportCardDoc = {
    language: ctx.language,
    school: { name: s.school_name || ctx.schoolName, logoUrl: s.school_logo || ctx.schoolLogo || null, address: s.school_address || null },
    student: {
      name: `${c.students?.first_name ?? ""} ${c.students?.last_name ?? ""}`.trim(),
      identifier: c.students?.admission_number || c.students?.matric_number || "",
      className: c.class_sections?.name ?? "",
    },
    period: { name: c.semesters?.name ?? "", session: c.semesters?.academic_sessions?.name ?? "" },
    terms: { learner: ctx.terms.learner, unit: ctx.terms.unit, average: ctx.terms.average, head: ctx.terms.head, educator: ctx.terms.educator },
    scale: { name: c.grading_scales?.name ?? "", scoreMax: Number(c.grading_scales?.score_max ?? 100), pointMax: c.grading_scales?.point_max ? Number(c.grading_scales.point_max) : null },
    card: {
      subjects_count: c.subjects_count, total_score: c.total_score, average: c.average, gpa: c.gpa,
      position: c.position, class_size: c.class_size, attendance_present: c.attendance_present, attendance_total: c.attendance_total,
      class_teacher_comment: c.class_teacher_comment, head_comment: c.head_comment, traits: c.traits ?? {},
      award_label: c.award_label, promotion_status: c.promotion_status,
      next_term_begins: c.next_term_begins ? formatDate(c.next_term_begins) : null,
    },
    items, componentOrder: order,
    issuedOn: formatDate(new Date()),
  };
  return buildReportCardHtml(doc);
}

/** Several cards in one printable document (page break between cards). */
export function joinCardDocuments(htmls: string[]): string {
  if (htmls.length <= 1) return htmls[0] ?? "";
  const bodies = htmls.map((h) => h.slice(h.indexOf("<body>") + 6, h.lastIndexOf("</body>")));
  const head = htmls[0].slice(0, htmls[0].indexOf("<body>"));
  return `${head}<body>${bodies.map((b, i) => `<section style="${i ? "page-break-before:always" : ""}">${b}</section>`).join("")}</body></html>`;
}
