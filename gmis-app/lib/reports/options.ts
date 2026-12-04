/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Picker options shared by report card / promotion screens.

import type { SupabaseClient } from "@supabase/supabase-js";

export interface Option { value: string; label: string; current?: boolean }

export async function loadPeriodOptions(db: SupabaseClient): Promise<Option[]> {
  const { data } = await db.from("semesters")
    .select("id, name, is_current, academic_sessions(name, start_year)")
    .order("created_at", { ascending: false });
  return ((data ?? []) as any[]).map((s) => ({
    value: s.id, label: `${s.name} · ${s.academic_sessions?.name ?? ""}`, current: !!s.is_current,
  }));
}

export async function loadSessionOptions(db: SupabaseClient): Promise<Option[]> {
  const { data } = await db.from("academic_sessions").select("id, name, is_current").order("start_year", { ascending: false });
  return ((data ?? []) as any[]).map((s) => ({ value: s.id, label: s.name, current: !!s.is_current }));
}

/** All sections (admin) or the caller's own classes (homeroom / class-teacher allocation). */
export async function loadSectionOptions(db: SupabaseClient, opts: { lecturerId?: string | null } = {}): Promise<Option[]> {
  if (opts.lecturerId) {
    const [home, alloc] = await Promise.all([
      db.from("class_sections").select("id, name, academic_sessions(name, is_current)").eq("homeroom_teacher_id", opts.lecturerId),
      db.from("teaching_allocations").select("class_section_id, class_sections(id, name, academic_sessions(name, is_current))")
        .eq("lecturer_id", opts.lecturerId).eq("is_active", true).in("allocation_role", ["class_teacher", "homeroom"]),
    ]);
    const rows = [
      ...((home.data ?? []) as any[]),
      ...((alloc.data ?? []) as any[]).map((a) => a.class_sections).filter(Boolean),
    ];
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(r.id) && seen.add(r.id))
      .map((r) => ({ value: r.id, label: `${r.name} · ${r.academic_sessions?.name ?? ""}`, current: !!r.academic_sessions?.is_current }))
      .sort((a, b) => Number(b.current) - Number(a.current) || a.label.localeCompare(b.label));
  }
  const { data } = await db.from("class_sections").select("id, name, academic_sessions(name, is_current)").eq("is_active", true).order("name");
  return ((data ?? []) as any[])
    .map((r) => ({ value: r.id, label: `${r.name} · ${r.academic_sessions?.name ?? ""}`, current: !!r.academic_sessions?.is_current }))
    .sort((a, b) => Number(b.current) - Number(a.current) || a.label.localeCompare(b.label));
}

/** Does this school's DB have report cards (migration 0008)? */
export async function hasReportCards(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from("report_cards").select("id").limit(1);
  return !(error && (error.code === "42P01" || error.code === "PGRST205"));
}
