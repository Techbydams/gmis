/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Data access for the grading engine (migration 0007). Every screen first
// checks `useGradingEngine()`: schools not yet upgraded keep the legacy flow.

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useTenant } from "@/context/TenantContext";
import type { GradingScale, GradeBand, AssessmentComponent, AwardClass, ScaleType } from "./engine";

const engineCache = new Map<string, boolean>();

/** null while probing, then whether this school's DB has the grading engine. */
export function useGradingEngine(): { available: boolean | null; db: SupabaseClient | null } {
  const { tenantDb: db, slug } = useTenant();
  const key = slug ?? "";
  const [available, setAvailable] = useState<boolean | null>(engineCache.has(key) ? engineCache.get(key)! : null);

  useEffect(() => {
    if (!db || engineCache.has(key)) return;
    let alive = true;
    db.from("grading_scales").select("id").limit(1).then(({ error }) => {
      // 42P01 = table missing (pre-0007). Any other error: assume available and let the screen report it.
      const ok = !(error && (error.code === "42P01" || error.code === "PGRST205"));
      engineCache.set(key, ok);
      if (alive) setAvailable(ok);
    });
    return () => { alive = false; };
  }, [db, key]);

  return { available, db };
}

export interface ScaleRow extends GradingScale {
  id: string;
  is_default: boolean;
  is_active: boolean;
  language: string;
}
export interface BlueprintRow {
  id: string;
  code: string;
  name: string;
  stage_id: string | null;
  grading_scale_id: string | null;
  is_default: boolean;
  is_active: boolean;
  components: (AssessmentComponent & { sort_order: number })[];
}
export interface AwardRow extends AwardClass { id: string; scale_id: string; }

export async function loadScales(db: SupabaseClient): Promise<ScaleRow[]> {
  const [s, b] = await Promise.all([
    db.from("grading_scales").select("*").order("name"),
    db.from("grading_scale_bands").select("*").order("sort_order"),
  ]);
  if (s.error) throw s.error;
  const bands = (b.data ?? []) as (GradeBand & { scale_id: string })[];
  return ((s.data ?? []) as any[]).map((r) => ({
    ...r,
    scale_type: r.scale_type as ScaleType,
    score_max: Number(r.score_max),
    point_max: r.point_max === null ? null : Number(r.point_max),
    pass_mark: Number(r.pass_mark),
    bands: bands.filter((x) => x.scale_id === r.id).map((x) => ({
      label: x.label, min_score: Number(x.min_score), max_score: Number(x.max_score),
      grade_point: x.grade_point === null ? null : Number(x.grade_point), remark: x.remark, is_pass: x.is_pass,
    })),
  }));
}

export async function loadBlueprints(db: SupabaseClient): Promise<BlueprintRow[]> {
  const [b, c] = await Promise.all([
    db.from("assessment_blueprints").select("*").order("name"),
    db.from("assessment_components").select("*").order("sort_order"),
  ]);
  if (b.error) throw b.error;
  const comps = (c.data ?? []) as any[];
  return ((b.data ?? []) as any[]).map((r) => ({
    ...r,
    components: comps.filter((x) => x.blueprint_id === r.id).map((x) => ({
      id: x.id, code: x.code, name: x.name, component_type: x.component_type,
      weight: Number(x.weight), max_score: Number(x.max_score), sort_order: x.sort_order,
    })),
  }));
}

export async function loadAwards(db: SupabaseClient): Promise<AwardRow[]> {
  const { data, error } = await db.from("award_classes").select("*").order("sort_order");
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => ({ ...r, min_value: Number(r.min_value), max_value: Number(r.max_value) }));
}

/** Upsert scale/blueprint/awards by code (admin). See seed_grading_preset in 0007. */
export async function seedGradingPreset(db: SupabaseClient, payload: Record<string, unknown>) {
  const { data, error } = await db.rpc("seed_grading_preset", { p_payload: payload });
  if (error) throw error;
  return data as { success: boolean; scale_id: string | null; blueprint_id: string | null };
}

export function scalePayload(s: Partial<ScaleRow> & { code: string; name: string }, withBands = true) {
  return {
    code: s.code, name: s.name, scale_type: s.scale_type ?? "gpa", score_max: s.score_max ?? 100,
    point_max: s.point_max ?? null, pass_mark: s.pass_mark ?? 40, decimals: s.decimals ?? 0,
    show_class_rank: s.show_class_rank ?? false, language: s.language ?? "en",
    ...(withBands ? { bands: (s.bands ?? []).map((b) => ({ ...b })) } : {}),
  };
}

export async function getGradingConfig(db: SupabaseClient): Promise<{ enable_rankings: boolean; default_scale_id: string | null; default_blueprint_id: string | null }> {
  const { data, error } = await db.rpc("get_grading_config");
  if (error) throw error;
  return data as any;
}

export async function resolveForCourse(db: SupabaseClient, courseId: string): Promise<{ scaleId: string | null; blueprintId: string | null }> {
  const [s, b] = await Promise.all([
    db.rpc("resolve_grading_scale", { p_course_id: courseId }),
    db.rpc("resolve_blueprint", { p_course_id: courseId }),
  ]);
  return { scaleId: (s.data as string) ?? null, blueprintId: (b.data as string) ?? null };
}

export interface Standing {
  cgpa: number | null; gpa: number | null; average: number | null; total_units: number | null;
  point_max: number | null; score_max: number | null; scale_type: ScaleType | null;
  award_cumulative: string | null; award_period: string | null;
}

export async function getStudentStanding(db: SupabaseClient, studentId: string, periodId?: string | null): Promise<Standing | null> {
  const { data, error } = await db.rpc("get_student_standing", { p_student_id: studentId, p_period_id: periodId ?? null });
  if (error) return null;
  const d = data as any;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    cgpa: num(d.cgpa), gpa: num(d.gpa), average: num(d.average), total_units: num(d.total_units),
    point_max: num(d.point_max), score_max: num(d.score_max), scale_type: d.scale_type ?? null,
    award_cumulative: d.award_cumulative ?? null, award_period: d.award_period ?? null,
  };
}
