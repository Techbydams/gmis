/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Phase 7 — multi-school groups. Platform (master) DB only: groups,
// members and group admins (migration 0015) and the group-portal Edge
// Function, which reads each member school's service-only aggregate
// (tenant migration 0016). Nothing here touches a school's own data.

import { supabase } from "@/lib/supabase";

export type GroupRole = "owner" | "analyst" | "academic_lead";

export interface InstitutionGroup {
  id: string; name: string; slug: string; country_code: string | null;
  default_language: string; is_active: boolean;
}

export interface FeeTotal { currency_code: string; collected_30d: number; collected_365d: number; payments_365d: number }

export interface SchoolMetrics {
  schema?: number;
  generated_at?: string;
  currency_code?: string;
  currency_minor_units?: number;
  students?: { active: number; pending: number; total: number };
  by_stage?: { stage: string | null; count: number }[];
  staff?: { active: number };
  attendance_30d?: { marked: number; present: number; late: number };
  staff_attendance_30d?: { marked: number; present: number };
  fees?: FeeTotal[];
  payments_awaiting_review?: number;
  results_365d?: { published: number; average_score: number | null; graded: number; passed: number };
  report_cards_published_365d?: number;
}

export interface GroupSchool {
  org_id: string; name: string; slug: string; role: "member" | "flagship";
  country_code: string | null; currency_code: string | null; logo_url: string | null;
  joined_at: string; status: "ok" | "unavailable"; captured_at: string | null; metrics: SchoolMetrics;
}

export interface GroupSummary { group: InstitutionGroup; schools: GroupSchool[] }

export interface GroupAdminRow {
  id: string; group_id: string; email: string; full_name: string | null;
  role: GroupRole; is_active: boolean; last_login: string | null;
}

export interface GroupMemberRow {
  org_id: string; name: string; slug: string; role: "member" | "flagship";
  country_code: string | null; currency_code: string | null; logo_url: string | null; joined_at: string;
}

/** Errors the screens translate; anything else is a generic failure. */
export class GroupError extends Error {}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("group-portal", { body });
  if (error) {
    let msg = "failed";
    try {
      const ctx = (error as { context?: Response }).context;
      const parsed = ctx ? await ctx.json() : null;
      if (parsed?.error) msg = String(parsed.error);
    } catch { /* keep generic */ }
    throw new GroupError(msg);
  }
  return data as T;
}

// ── Group admin (gmis.app/group) ───────────────────────────
/** The signed-in user's active group-admin rows (readable before aal2). */
export async function fetchMyGroupMemberships(): Promise<{ group_id: string; role: GroupRole }[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase.from("group_admins")
    .select("group_id, role").eq("supabase_uid", user.id).eq("is_active", true);
  if (error) return [];
  return (data ?? []) as { group_id: string; role: GroupRole }[];
}

/** Groups the signed-in admin can open (needs aal2; inactive groups are hidden by RLS). */
export async function fetchMyGroups(): Promise<InstitutionGroup[]> {
  const { data, error } = await supabase.from("institution_groups")
    .select("id, name, slug, country_code, default_language, is_active").eq("is_active", true).order("name");
  if (error) return [];
  return (data ?? []) as InstitutionGroup[];
}

export function fetchGroupSummary(groupId: string, refresh = false): Promise<GroupSummary> {
  return invoke<GroupSummary>({ action: "summary", groupId, refresh });
}

export async function touchGroupLogin(): Promise<void> {
  await supabase.rpc("touch_group_admin_login");
}

// ── Platform console ───────────────────────────────────────
/** null = the platform DB has no 0015 tables yet (panel shows an upgrade notice). */
export async function fetchGroupsAdmin(): Promise<InstitutionGroup[] | null> {
  const { data, error } = await supabase.from("institution_groups")
    .select("id, name, slug, country_code, default_language, is_active").order("name");
  if (error) return null;
  return (data ?? []) as InstitutionGroup[];
}

export async function fetchGroupMembersAdmin(groupId: string): Promise<GroupMemberRow[]> {
  const { data, error } = await supabase.rpc("get_group_members", { p_group_id: groupId });
  if (error) throw new GroupError(error.message);
  return (data ?? []) as GroupMemberRow[];
}

export async function fetchGroupAdminsAdmin(groupId: string): Promise<GroupAdminRow[]> {
  const { data, error } = await supabase.from("group_admins")
    .select("id, group_id, email, full_name, role, is_active, last_login").eq("group_id", groupId).order("email");
  if (error) throw new GroupError(error.message);
  return (data ?? []) as GroupAdminRow[];
}

function rpcError(message: string): GroupError {
  const m = message.toLowerCase();
  if (m.includes("not_authorized")) return new GroupError("mfa_required");
  if (m.includes("school_in_other_group")) return new GroupError("school_in_other_group");
  if (m.includes("duplicate key") || m.includes("unique")) return new GroupError("slug_taken");
  if (m.includes("check constraint") || m.includes("violates")) return new GroupError("invalid");
  return new GroupError("failed");
}

export async function saveGroup(draft: {
  id?: string; name: string; slug: string; country_code: string | null; default_language: "en" | "fr"; is_active: boolean;
}): Promise<string> {
  const { data, error } = await supabase.rpc("upsert_institution_group", {
    p_id: draft.id ?? null, p_name: draft.name, p_slug: draft.slug,
    p_country_code: draft.country_code, p_default_language: draft.default_language, p_is_active: draft.is_active,
  });
  if (error) throw rpcError(error.message);
  return data as string;
}

export async function setGroupMember(groupId: string, orgId: string, opts: { role?: "member" | "flagship"; remove?: boolean } = {}) {
  const { error } = await supabase.rpc("set_group_member", {
    p_group_id: groupId, p_org_id: orgId, p_role: opts.role ?? "member", p_remove: !!opts.remove,
  });
  if (error) throw rpcError(error.message);
}

export async function setGroupAdmin(adminId: string, opts: { role?: GroupRole; is_active?: boolean; remove?: boolean }) {
  const { error } = await supabase.rpc("set_group_admin", {
    p_admin_id: adminId, p_role: opts.role ?? null, p_is_active: opts.is_active ?? null, p_remove: !!opts.remove,
  });
  if (error) throw rpcError(error.message);
}

export function addGroupAdmin(input: { groupId: string; email: string; fullName?: string; role: GroupRole }) {
  return invoke<{ id: string; newAccount: boolean; temporaryPassword: string | null }>({ action: "add_admin", ...input });
}

// ── Aggregation helpers (pure) ─────────────────────────────
export interface GroupTotals {
  learners: number; pending: number; staff: number;
  attendance: { marked: number; present: number };
  staffAttendance: { marked: number; present: number };
  results: { graded: number; passed: number; published: number; weightedScore: number; scored: number };
  reportCards: number; awaitingReview: number;
  fees: FeeTotal[];
  byStage: { stage: string | null; count: number }[];
}

/** Sums every school; fees stay per currency (never converted). */
export function totalsOf(schools: GroupSchool[]): GroupTotals {
  const t: GroupTotals = {
    learners: 0, pending: 0, staff: 0,
    attendance: { marked: 0, present: 0 }, staffAttendance: { marked: 0, present: 0 },
    results: { graded: 0, passed: 0, published: 0, weightedScore: 0, scored: 0 },
    reportCards: 0, awaitingReview: 0, fees: [], byStage: [],
  };
  const fees = new Map<string, FeeTotal>();
  const stages = new Map<string, number>();
  for (const s of schools) {
    const m = s.metrics ?? {};
    t.learners += m.students?.active ?? 0;
    t.pending  += m.students?.pending ?? 0;
    t.staff    += m.staff?.active ?? 0;
    t.attendance.marked       += m.attendance_30d?.marked ?? 0;
    t.attendance.present      += m.attendance_30d?.present ?? 0;
    t.staffAttendance.marked  += m.staff_attendance_30d?.marked ?? 0;
    t.staffAttendance.present += m.staff_attendance_30d?.present ?? 0;
    const r = m.results_365d;
    if (r) {
      t.results.graded += r.graded ?? 0; t.results.passed += r.passed ?? 0; t.results.published += r.published ?? 0;
      if (r.average_score != null && r.published > 0) {
        t.results.weightedScore += Number(r.average_score) * r.published; t.results.scored += r.published;
      }
    }
    t.reportCards    += m.report_cards_published_365d ?? 0;
    t.awaitingReview += m.payments_awaiting_review ?? 0;
    for (const f of m.fees ?? []) {
      const prev = fees.get(f.currency_code) ?? { currency_code: f.currency_code, collected_30d: 0, collected_365d: 0, payments_365d: 0 };
      prev.collected_30d  += Number(f.collected_30d) || 0;
      prev.collected_365d += Number(f.collected_365d) || 0;
      prev.payments_365d  += Number(f.payments_365d) || 0;
      fees.set(f.currency_code, prev);
    }
    for (const b of m.by_stage ?? []) {
      const key = b.stage ?? "";
      stages.set(key, (stages.get(key) ?? 0) + (b.count ?? 0));
    }
  }
  t.fees = [...fees.values()].sort((a, b) => a.currency_code.localeCompare(b.currency_code));
  t.byStage = [...stages.entries()].map(([k, count]) => ({ stage: k || null, count })).sort((a, b) => b.count - a.count);
  return t;
}

/** Percentage rounded to one decimal, or null when nothing was recorded. */
export function rate(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}
