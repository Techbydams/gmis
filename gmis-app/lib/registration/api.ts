/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Registration operations (migration 0014): windows, course-selection rules,
// adviser approval, approval chains, ledger, degree progress. Every rule is
// enforced on the server; this file only calls the RPCs and shapes results.

import type { SupabaseClient } from "@supabase/supabase-js";
import * as DocumentPicker from "expo-document-picker";
import QRCode from "qrcode";
import { escapeHtml } from "@/lib/helpers";

export interface Slot { day: string; start: string; end: string; venue: string | null }
export interface OfferedCourse {
  id: string; code: string; name: string; credits: number; level: string | null; semester: string | null;
  is_elective: boolean; in_programme: boolean; compulsory: boolean; carry_over: boolean; passed: boolean;
  prereq_missing: string[]; places_left: number | null; slots: Slot[];
}
export interface RegistrationContext {
  student: { id: string; level: string | null; status: string };
  window: { label: string; closes_at: string } | null;
  add_drop_window: { label: string; closes_at: string } | null;
  next_window: { label: string; opens_at: string } | null;
  rules: { min_credits: number; max_credits: number; base_max_credits: number; requires_approval: boolean };
  fee_clearance: { cleared: boolean; items: { fee_type_id: string; name: string | null; paid: boolean }[] };
  registration: { id: string; status: "draft" | "submitted" | "approved" | "rejected"; total_credits: number;
                  decision_note: string | null; form_code: string | null; submitted_at: string | null } | null;
  selected: string[];
  courses: OfferedCourse[];
}
export interface Problem { course_id?: string; code: string; message: string }

/** True when the school's database has migration 0014. */
export async function hasRegistrationEngine(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from("academic_windows").select("id").limit(1);
  return !error;
}

export async function currentPeriod(db: SupabaseClient): Promise<{ session: string | null; semester: string | null }> {
  const { data } = await db.from("org_settings_public").select("current_session, current_semester").limit(1).maybeSingle();
  return { session: (data as any)?.current_session ?? null, semester: (data as any)?.current_semester ?? null };
}

export async function loadRegistrationContext(db: SupabaseClient, session: string, semester: string): Promise<RegistrationContext> {
  const { data, error } = await db.rpc("get_registration_context", { p_session: session, p_semester: semester });
  if (error) throw new Error(friendlyRegistrationError(error.message));
  return data as RegistrationContext;
}

export async function saveRegistration(db: SupabaseClient, session: string, semester: string, courseIds: string[], submit: boolean)
  : Promise<{ ok: true; status: string; total_credits: number } | { ok: false; problems: Problem[] }> {
  const { data, error } = await db.rpc("save_course_registration", {
    p_session: session, p_semester: semester, p_course_ids: courseIds, p_submit: submit,
  });
  if (error) throw new Error(friendlyRegistrationError(error.message));
  return data as any;
}

/** Clashes between chosen courses, computed locally for instant feedback (the server re-checks). */
export function localClashes(courses: OfferedCourse[], chosen: Set<string>): Map<string, string> {
  const picked = courses.filter((c) => chosen.has(c.id));
  const out = new Map<string, string>();
  for (let i = 0; i < picked.length; i++) for (let j = i + 1; j < picked.length; j++) {
    for (const a of picked[i].slots) for (const b of picked[j].slots) {
      if (a.day === b.day && a.start < b.end && b.start < a.end) {
        out.set(picked[i].id, picked[j].code); out.set(picked[j].id, picked[i].code);
      }
    }
  }
  return out;
}

// ── Approval requests ──────────────────────────────────────
export type RequestType = "add_drop" | "extra_credit" | "suspension" | "placement" | "off_campus" | "other";
export interface ChainRow { request_type: RequestType; label: string; steps: { label: string; approver: string }[]; needs_document: boolean; window_type: string | null }
export interface RequestRow {
  id: string; request_type: RequestType; status: string; current_step: number; reason: string; payload: any;
  attachment_path: string | null; created_at: string; student_id: string;
  approval_steps: { step_no: number; label: string; approver: string; decision: string | null; note: string | null; decided_at: string | null }[];
  students?: { first_name: string; last_name: string; matric_number: string | null; level: string | null } | null;
}

export async function loadChains(db: SupabaseClient): Promise<ChainRow[]> {
  const { data } = await db.from("approval_chains").select("request_type, label, steps, needs_document, window_type").eq("is_active", true);
  return (data ?? []) as ChainRow[];
}

export async function loadRequests(db: SupabaseClient, opts: { studentId?: string; status?: string } = {}): Promise<RequestRow[]> {
  let q = db.from("approval_requests")
    .select("id, request_type, status, current_step, reason, payload, attachment_path, created_at, student_id, approval_steps(step_no, label, approver, decision, note, decided_at), students(first_name, last_name, matric_number, level)")
    .order("created_at", { ascending: false }).limit(200);
  if (opts.studentId) q = q.eq("student_id", opts.studentId);
  if (opts.status) q = q.eq("status", opts.status);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => ({ ...r, approval_steps: [...(r.approval_steps ?? [])].sort((a: any, b: any) => a.step_no - b.step_no) }));
}

export async function submitRequest(db: SupabaseClient, type: RequestType, reason: string, payload: Record<string, unknown>, attachmentPath: string | null) {
  const { data, error } = await db.rpc("submit_approval_request", {
    p_type: type, p_reason: reason, p_payload: payload, p_attachment_path: attachmentPath,
  });
  if (error) throw new Error(friendlyRegistrationError(error.message));
  return data;
}

export async function withdrawRequest(db: SupabaseClient, id: string) {
  const { error } = await db.rpc("withdraw_approval_request", { p_id: id });
  if (error) throw new Error(friendlyRegistrationError(error.message));
}

export async function decideStep(db: SupabaseClient, id: string, approve: boolean, note: string) {
  const { error } = await db.rpc("decide_approval_step", { p_request_id: id, p_approve: approve, p_note: note || null });
  if (error) throw new Error(friendlyRegistrationError(error.message));
}

export async function decideRegistration(db: SupabaseClient, id: string, approve: boolean, note: string) {
  const { error } = await db.rpc("decide_term_registration", { p_id: id, p_approve: approve, p_note: note || null });
  if (error) throw new Error(friendlyRegistrationError(error.message));
}

export async function uploadRequestDocument(db: SupabaseClient, studentId: string): Promise<{ path: string; name: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  if ((a.size ?? 0) > 5 * 1024 * 1024) throw new Error("The document must be 5 MB or smaller");
  const path = `${studentId}/${Date.now()}-${a.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80)}`;
  const body: Blob | ArrayBuffer = (a as any).file ?? (await fetch(a.uri).then((r) => r.arrayBuffer()));
  const { error } = await db.storage.from("request-documents").upload(path, body, { contentType: a.mimeType || "application/octet-stream" });
  if (error) throw error;
  return { path, name: a.name };
}

export async function requestDocumentUrl(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from("request-documents").createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not open the document");
  return data.signedUrl;
}

// ── Ledger & progress ──────────────────────────────────────
export interface Ledger {
  items: { fee_structure_id: string; name: string; session: string | null; semester: string | null; charged: number; paid: number }[];
  payments: { id: string; reference: string; amount: number; status: string; gateway: string; paid_at: string | null; created_at: string }[];
  total_charged: number; total_paid: number;
}
export async function loadLedger(db: SupabaseClient, studentId: string): Promise<Ledger | null> {
  const { data, error } = await db.rpc("get_student_ledger", { p_student_id: studentId });
  if (error) return null;
  return data as Ledger;
}

export interface Progress {
  programme: string | null; credits_required: number; credits_passed: number;
  courses: { course_id: string; code: string; name: string; credits: number; level: string; compulsory: boolean; status: "passed" | "failed" | "in_progress" | "not_taken" }[];
}
export async function loadProgress(db: SupabaseClient, studentId: string): Promise<Progress | null> {
  const { data, error } = await db.rpc("get_degree_progress", { p_student_id: studentId });
  if (error) return null;
  return data as Progress;
}

export function friendlyRegistrationError(msg: string): string {
  if (msg.startsWith("rate_limited")) return "Too many attempts. Wait a few minutes and try again.";
  if (msg.startsWith("window_closed")) return msg.replace(/^window_closed:\s*/, "").replace(/^./, (c) => c.toUpperCase());
  if (msg.startsWith("locked")) return "Your registration is already submitted. Use an add/drop request to change it.";
  if (msg.startsWith("registration_rules")) return "Use Course registration to change your courses.";
  if (msg.startsWith("cannot_apply")) return msg.replace(/^cannot_apply:\s*/, "Can't apply this change: ");
  return msg;
}

// ── Printed course form with a verification QR code ──────────
export async function buildCourseFormHtml(o: {
  school: string; learner: string; identifier: string; programme: string | null; level: string | null;
  session: string; semester: string; status: string; formCode: string | null; verifyUrl: string | null;
  courses: { code: string; name: string; credits: number }[];
}): Promise<string> {
  const qr = o.verifyUrl ? await QRCode.toString(o.verifyUrl, { type: "svg", margin: 0, width: 96 }) : "";
  const total = o.courses.reduce((a, c) => a + c.credits, 0);
  const rows = o.courses.map((c, i) =>
    `<tr><td>${i + 1}</td><td>${escapeHtml(c.code)}</td><td>${escapeHtml(c.name)}</td><td class="n">${c.credits}</td></tr>`).join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Course form</title><style>
  body{font-family:Arial,sans-serif;color:#0f172a;max-width:760px;margin:32px auto;padding:0 20px;font-size:13px}
  h1{font-size:18px;margin:0}.muted{color:#64748b}.head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px}
  table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}.n{text-align:right}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px;margin-top:12px}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:48px}
  .sig div{border-top:1px solid #0f172a;padding-top:6px;text-align:center}.qr svg{width:96px;height:96px}
  </style></head><body>
  <div class="head"><div><h1>${escapeHtml(o.school)}</h1><div class="muted">Course registration form · ${escapeHtml(o.session)} · ${escapeHtml(o.semester)}</div></div>
  <div class="qr">${qr}${o.formCode ? `<div class="muted" style="text-align:center">${escapeHtml(o.formCode)}</div>` : ""}</div></div>
  <div class="grid"><div><b>Learner:</b> ${escapeHtml(o.learner)}</div><div><b>ID:</b> ${escapeHtml(o.identifier)}</div>
  <div><b>Programme:</b> ${escapeHtml(o.programme ?? "—")}</div><div><b>Level:</b> ${escapeHtml(o.level ?? "—")}</div>
  <div><b>Status:</b> ${escapeHtml(o.status)}</div><div><b>Total credits:</b> ${total}</div></div>
  <table><thead><tr><th>#</th><th>Code</th><th>Course</th><th class="n">Credits</th></tr></thead><tbody>${rows}</tbody>
  <tfoot><tr><th colspan="3">Total</th><th class="n">${total}</th></tr></tfoot></table>
  <p class="muted" style="margin-top:16px">I declare that the courses above are the ones I registered for this period.</p>
  <div class="sig"><div>Learner</div><div>Adviser</div><div>Faculty officer</div></div>
  ${o.verifyUrl ? `<p class="muted" style="margin-top:24px">Scan the code or open ${escapeHtml(o.verifyUrl)} to check this form.</p>` : ""}
  </body></html>`;
}
