/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Starter academic templates (platform `academic_structure_templates`) →
 * payload for the tenant RPC `instantiate_academic_template(p_payload)`.
 * Level→stage inference mirrors the provisioning worker
 * (workers/provisioning-worker/src/sql/tenantBaselineMigrations.ts).
 */

import { supabase } from "@/lib/supabase";
import type { AcademicStructureTemplate } from "@/lib/phase1/types";

const DIVISION_TYPES = new Set([
  "faculty", "school", "college", "institute", "centre", "section",
  "cycle", "key_stage", "division", "department", "pathway", "stream", "custom",
]);

const PERIOD_TYPES = new Set(["term", "semester", "trimester", "quarter", "module_cycle", "session_block", "custom"]);

export function inferStageKeyForLevel(levelName: string, stageKeys: string[]): string {
  const lower = levelName.toLowerCase();
  const findAny = (candidates: string[]) => candidates.find((c) => stageKeys.includes(c));
  if (/^(kg|nursery|creche|playgroup|reception|eyfs|pre-?k|maternelle)/i.test(lower)) {
    return findAny(["nursery", "eyfs", "prek", "maternelle"]) ?? stageKeys[0];
  }
  if (/^(primary|kindergarten|grade [1-5]\b|year [1-6]\b|ci\b|cp\b|ce[12]|cm[12])/i.test(lower)) {
    return findAny(["primary", "elementary", "primaire"]) ?? stageKeys[0];
  }
  if (/^(jss|middle|grade [6-8]\b|year [7-9]\b|6ème|6eme|5ème|5eme|4ème|4eme|3ème|3eme)/i.test(lower)) {
    return findAny(["junior_secondary", "middle", "secondary", "college"]) ?? stageKeys[0];
  }
  if (/^(ss[s ]?[1-3]|grade (9|10|11|12)\b|year (10|11)\b|2nde|1ère|1ere|terminale)/i.test(lower)) {
    return findAny(["senior_secondary", "high", "secondary", "lycee"]) ?? stageKeys[0];
  }
  if (/^year (12|13)\b/i.test(lower)) return findAny(["sixth_form", "senior_secondary"]) ?? stageKeys[0];
  if (/^hnd/i.test(lower)) return findAny(["hnd"]) ?? stageKeys[0];
  if (/^nd/i.test(lower)) return findAny(["nd"]) ?? stageKeys[0];
  if (/^(masters|doctorate|pg)/i.test(lower)) return findAny(["postgraduate"]) ?? stageKeys[0];
  return stageKeys[0];
}

function levelCode(name: string): string {
  return name.trim().toUpperCase().replace(/\s+/g, "").slice(0, 32);
}

/** Build the instantiate_academic_template payload from a platform template. */
export function buildTemplatePayload(
  t: AcademicStructureTemplate,
  opts: { sessionName?: string; startYear?: number; endYear?: number; category?: string } = {},
): Record<string, unknown> {
  const stageKeys = (t.stages_seed ?? []).map((s) => s.key);
  const levels = (t.levels_seed ?? []).map((name, i) => {
    const raw = typeof name === "string" ? name : String((name as any)?.name ?? "");
    return { code: levelCode(raw), name: raw, stage_key: inferStageKeyForLevel(raw, stageKeys), sequence_order: i + 1 };
  });
  // Mark the last level of each stage terminal only for the final stage (graduation).
  const lastStage = stageKeys[stageKeys.length - 1];
  const lastIdx = levels.map((l) => l.stage_key).lastIndexOf(lastStage);
  const levelsOut = levels.map((l, i) => ({ ...l, is_terminal: i === lastIdx }));

  return {
    stages: (t.stages_seed ?? []).map((s, i) => ({ key: s.key, label: s.label, age_tier: s.age_tier ?? "adult", sort_order: i + 1 })),
    levels: levelsOut,
    divisions: (t.divisions_seed ?? []).map((d, i) => ({
      name: d.name,
      division_type: DIVISION_TYPES.has(d.level) ? d.level : "section",
      sort_order: i + 1,
    })),
    periods: (t.periods_seed ?? []).map((p, i) => ({
      name: p.name,
      period_type: p.type && PERIOD_TYPES.has(p.type) ? p.type : "term",
      order: p.order ?? i + 1,
    })),
    grading: t.grading_seed ?? [],
    session_name: opts.sessionName,
    start_year: opts.startYear,
    end_year: opts.endYear,
    institution_category: opts.category,
    country_code: t.country_code,
    currency_code: t.default_currency,
    currency_minor_units: t.currency_minor_units,
    locale: t.default_locale,
    timezone: t.default_timezone,
    default_language: t.default_language,
    date_format: t.date_format,
    terminology_overrides: t.terminology_seed ?? {},
  };
}

/** Active starter templates from the platform DB (publicly readable). */
export async function fetchStarterTemplates(): Promise<AcademicStructureTemplate[]> {
  const { data, error } = await supabase
    .from("academic_structure_templates")
    .select("*")
    .eq("is_active", true)
    .order("sort_order");
  if (error) throw error;
  return (data ?? []) as unknown as AcademicStructureTemplate[];
}

/**
 * Grading engine (0007) payload for seed_grading_preset from a template's
 * grading_seed / blueprints_seed. Blueprint components in templates only carry
 * weights, so each component is marked out of its weight (e.g. Exam 60 → /60).
 */
export function buildTemplateGradingPayload(t: AcademicStructureTemplate): Record<string, unknown> | null {
  const grading = t.grading_seed ?? [];
  if (grading.length === 0) return null;
  const hasPoints = grading.some((g) => Number(g.gp) > 0);
  const maxGp = Math.max(...grading.map((g) => Number(g.gp) || 0));
  const passMins = grading.filter((g) => Number(g.gp) > 0).map((g) => Number(g.min));
  const passMark = hasPoints && passMins.length ? Math.min(...passMins) : 40;
  const bp = (t.blueprints_seed ?? [])[0] as { name?: string; components?: { key: string; weight: number }[] } | undefined;
  const title = (k: string) => k.replace(/[_-]+/g, " ").replace(/w/g, (c) => c.toUpperCase());
  return {
    scale: {
      code: `tpl_${t.key}`.slice(0, 48), name: `${t.name} — scale`.slice(0, 120),
      scale_type: hasPoints ? "gpa" : "letter", score_max: 100, point_max: hasPoints ? maxGp : null,
      pass_mark: passMark, decimals: 0, language: t.default_language || "en",
      bands: grading.map((g) => ({
        label: g.grade, min_score: Number(g.min), max_score: Number(g.max),
        grade_point: hasPoints ? Number(g.gp) : null, remark: g.remark ?? null,
        is_pass: hasPoints ? Number(g.gp) > 0 : Number(g.min) >= passMark,
      })),
    },
    ...(bp?.components?.length ? {
      blueprint: {
        code: `tpl_${t.key}`.slice(0, 48), name: (bp.name || `${t.name} assessment`).slice(0, 120),
        components: bp.components.map((c) => ({
          code: c.key, name: title(c.key),
          component_type: /exam|composition/i.test(c.key) ? "exam" : /homework|devoir|assignment/i.test(c.key) ? "assignment" : "test",
          weight: Number(c.weight), max_score: Number(c.weight),
        })),
      },
    } : {}),
    make_default: true,
    stage_keys: (t.stages_seed ?? []).map((st) => st.key),
  };
}
