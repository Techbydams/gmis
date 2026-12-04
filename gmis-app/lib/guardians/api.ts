/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Guardians, safety profiles and guardian–teacher messages (migration 0010).
// Schools without 0010 fall back to the legacy students.parent_supabase_uid link.

import type { SupabaseClient } from "@supabase/supabase-js";

export type GuardianPerm =
  | "can_view_academics" | "can_view_attendance" | "can_view_fees" | "can_make_payments" | "can_message_teachers";

export const GUARDIAN_PERMS: { key: GuardianPerm; label: string }[] = [
  { key: "can_view_academics",   label: "Results & report cards" },
  { key: "can_view_attendance",  label: "Attendance" },
  { key: "can_view_fees",        label: "Fees & payment history" },
  { key: "can_make_payments",    label: "Make payments" },
  { key: "can_message_teachers", label: "Message teachers" },
];

export interface WardLink {
  student_id: string; first_name: string | null; last_name: string | null;
  matric_number: string | null; level: string | null; status: string | null;
  relationship: string; is_primary: boolean; age_tier: string;
  can_view_academics: boolean; can_view_attendance: boolean; can_view_fees: boolean;
  can_make_payments: boolean; can_message_teachers: boolean;
}

export interface GuardianLinkRow {
  id: string; student_id: string; relationship: string; is_primary: boolean; is_emergency_contact: boolean;
  pickup_authorized: boolean; is_active: boolean; verified_at: string | null;
  can_view_academics: boolean; can_view_attendance: boolean; can_view_fees: boolean;
  can_make_payments: boolean; can_message_teachers: boolean;
  guardians: { id: string; full_name: string; email: string | null; phone: string | null } | null;
}

export interface SafetyProfile {
  student_id: string; medical_notes: string | null; allergies: string | null; blood_group: string | null;
  emergency_contacts: { name: string; phone: string; relationship?: string }[];
}

const missing = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202");

export async function hasGuardians(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from("student_guardians").select("id").limit(1);
  return !missing(error);
}

/** Wards of the signed-in guardian, with what they may see. */
export async function loadMyWards(db: SupabaseClient, uid: string): Promise<WardLink[]> {
  const { data, error } = await db.rpc("get_my_wards");
  if (!error) return (data ?? []) as WardLink[];
  if (!missing(error)) throw error;
  const { data: legacy } = await db.from("students")
    .select("id, first_name, last_name, matric_number, level, status").eq("parent_supabase_uid", uid).order("first_name");
  return ((legacy ?? []) as any[]).map((s) => ({
    student_id: s.id, first_name: s.first_name, last_name: s.last_name, matric_number: s.matric_number,
    level: s.level, status: s.status, relationship: "parent", is_primary: true, age_tier: "adult",
    can_view_academics: true, can_view_attendance: true, can_view_fees: true, can_make_payments: true, can_message_teachers: false,
  }));
}

export const wardName = (w: Pick<WardLink, "first_name" | "last_name">) =>
  `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim() || "Learner";

export function friendlyGuardianError(message: string): string {
  if (message.startsWith("rate_limited")) return "Too many attempts. Please wait a few minutes and try again.";
  if (message.includes("invalid_or_expired")) return "That code is invalid or has expired. Ask the school for a new one.";
  return message;
}

export async function claimGuardianCode(db: SupabaseClient, code: string): Promise<{ student_name: string }> {
  const { data, error } = await db.rpc("claim_guardian_with_token", { p_token: code.trim() });
  if (error) throw new Error(friendlyGuardianError(error.message));
  return data as { student_name: string };
}

// ── Admin ────────────────────────────────────────────────────
export async function listGuardianLinks(db: SupabaseClient, studentId: string): Promise<GuardianLinkRow[]> {
  const { data, error } = await db.from("student_guardians")
    .select("id, student_id, relationship, is_primary, is_emergency_contact, pickup_authorized, is_active, verified_at, can_view_academics, can_view_attendance, can_view_fees, can_make_payments, can_message_teachers, guardians(id, full_name, email, phone)")
    .eq("student_id", studentId).order("created_at");
  if (error) throw error;
  return (data ?? []) as unknown as GuardianLinkRow[];
}

export async function createGuardianLink(
  db: SupabaseClient,
  input: { studentId: string; fullName: string; email?: string; phone?: string; relationship: string; flags: Partial<Record<GuardianPerm | "is_primary" | "is_emergency_contact" | "pickup_authorized", boolean>> },
): Promise<{ code: string; expires_at: string }> {
  const { data, error } = await db.rpc("create_guardian_link", {
    p_student_id: input.studentId, p_full_name: input.fullName, p_email: input.email || null,
    p_phone: input.phone || null, p_relationship: input.relationship, p_flags: input.flags,
  });
  if (error) throw error;
  return data as { code: string; expires_at: string };
}

export async function updateGuardianLink(db: SupabaseClient, id: string, patch: Partial<GuardianLinkRow>) {
  const { guardians: _g, id: _i, student_id: _s, verified_at: _v, ...rest } = patch;
  const { error } = await db.from("student_guardians").update({ ...rest, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function getSafetyProfile(db: SupabaseClient, studentId: string): Promise<SafetyProfile | null> {
  const { data, error } = await db.from("student_safety_profiles")
    .select("student_id, medical_notes, allergies, blood_group, emergency_contacts").eq("student_id", studentId).maybeSingle();
  if (error && !missing(error)) throw error;
  return (data as SafetyProfile) ?? null;
}

export async function saveSafetyProfile(db: SupabaseClient, p: SafetyProfile) {
  const { error } = await db.from("student_safety_profiles").upsert({ ...p, updated_at: new Date().toISOString() });
  if (error) throw error;
}

// ── Messages ─────────────────────────────────────────────────
export interface GuardianMessage {
  id: string; student_id: string; guardian_id: string; lecturer_id: string;
  sender_role: "guardian" | "teacher"; body: string; read_at: string | null; created_at: string;
}

export async function listMessages(db: SupabaseClient, filter: { studentId?: string; lecturerId?: string; guardianId?: string }) {
  let q = db.from("guardian_teacher_messages").select("*").order("created_at", { ascending: true }).limit(500);
  if (filter.studentId)  q = q.eq("student_id", filter.studentId);
  if (filter.lecturerId) q = q.eq("lecturer_id", filter.lecturerId);
  if (filter.guardianId) q = q.eq("guardian_id", filter.guardianId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as GuardianMessage[];
}

export async function sendMessage(db: SupabaseClient, m: Omit<GuardianMessage, "id" | "read_at" | "created_at">) {
  const { error } = await db.from("guardian_teacher_messages").insert(m);
  if (error) throw new Error(friendlyGuardianError(error.message.includes("row-level security")
    ? "You can only message teachers who teach this learner." : error.message));
}

export async function markThreadRead(db: SupabaseClient, studentId: string, guardianId: string, lecturerId: string) {
  await db.rpc("mark_guardian_thread_read", { p_student_id: studentId, p_guardian_id: guardianId, p_lecturer_id: lecturerId });
}

/** Teachers of a learner the guardian may message (course lecturers + homeroom). */
export async function teachersOfStudent(db: SupabaseClient, studentId: string): Promise<{ id: string; full_name: string }[]> {
  const [{ data: regs }, { data: stu }] = await Promise.all([
    db.from("semester_registrations").select("courses(lecturer_id, lecturers(id, full_name))").eq("student_id", studentId),
    db.from("students").select("class_section_id, class_sections(homeroom_teacher_id, lecturers(id, full_name))").eq("id", studentId).maybeSingle(),
  ]);
  const map = new Map<string, string>();
  ((regs ?? []) as any[]).forEach((r) => { const l = r.courses?.lecturers; if (l?.id) map.set(l.id, l.full_name); });
  const h = (stu as any)?.class_sections?.lecturers; if (h?.id) map.set(h.id, h.full_name);
  return [...map.entries()].map(([id, full_name]) => ({ id, full_name })).sort((a, b) => a.full_name.localeCompare(b.full_name));
}
