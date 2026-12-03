/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * GMIS grading engine v2 — pure functions (no React / no IO).
 *
 * Mirrors the SQL in migration 0007 (grade_for_score, the result rollup and
 * get_student_standing) so previews in the app match what the server stores.
 *
 * Conventions
 *  - Scores live in the scale's own units: 0..score_max (100 for percentage
 *    scales, 20 for the French /20 scale, …).
 *  - A band matches when score >= min_score; the highest such band wins
 *    (gaps like 69 / 70 can't swallow 69.5). Below every band → lowest band.
 *  - Component weights are percentages that sum to 100.
 *  - Totals are rounded half-up to the scale's `decimals` before lookup.
 */

export type ScaleType = "gpa" | "percentage" | "letter" | "points" | "competency" | "pass_fail";

export interface GradeBand {
  label: string;
  min_score: number;
  max_score: number;
  grade_point: number | null;
  remark?: string | null;
  is_pass: boolean;
}

export interface GradingScale {
  code: string;
  name: string;
  scale_type: ScaleType;
  score_max: number;          // e.g. 100 or 20
  point_max: number | null;   // e.g. 5, 4 (GPA scales)
  pass_mark: number;          // in score units
  decimals: number;           // rounding of totals before band lookup
  show_class_rank: boolean;
  bands: GradeBand[];
}

export interface AssessmentComponent {
  id: string;
  code: string;
  name: string;
  weight: number;     // % of the final total
  max_score: number;  // raw score ceiling teachers enter against
  component_type: "ca" | "test" | "exam" | "assignment" | "practical" | "observation";
}

export interface AwardClass {
  label: string;
  min_value: number;
  max_value: number;
  applies_to: "cumulative" | "period";
}

export interface GradeResult {
  score: number;              // in scale units
  label: string;
  grade_point: number | null;
  remark: string | null;
  is_pass: boolean;
}

/** Round half-up to `decimals` (avoids 2.675 → 2.67 binary surprises). */
export function roundTo(value: number, decimals: number): number {
  const f = Math.pow(10, Math.max(0, decimals));
  return Math.round((value + Number.EPSILON) * f) / f;
}

/** Band for a score (in scale units). */
export function gradeForScore(scale: GradingScale, rawScore: number): GradeResult {
  const score = roundTo(Math.min(Math.max(rawScore, 0), scale.score_max), scale.decimals);
  const sorted = [...scale.bands].sort((a, b) => b.min_score - a.min_score);
  if (sorted.length === 0) {
    return { score, label: "—", grade_point: null, remark: null, is_pass: score >= scale.pass_mark };
  }
  const band = sorted.find((b) => score >= b.min_score) ?? sorted[sorted.length - 1];
  return { score, label: band.label, grade_point: band.grade_point, remark: band.remark ?? null, is_pass: band.is_pass };
}

export interface RollupInput {
  components: AssessmentComponent[];
  /** raw scores keyed by component id; null/undefined = not yet entered */
  scores: Record<string, number | null | undefined>;
  scale: GradingScale;
}

export interface RollupResult extends GradeResult {
  ca_score: number;           // non-exam part, scale units
  exam_score: number;         // exam part, scale units
  complete: boolean;          // every component has a score
  breakdown: Record<string, { raw: number | null; max: number; weight: number; weighted: number }>;
}

/**
 * Weighted total of component scores in the scale's units, then graded.
 * Missing components count as 0 but `complete` is false.
 */
export function rollup({ components, scores, scale }: RollupInput): RollupResult {
  let pct = 0, caPct = 0, examPct = 0, complete = true;
  const breakdown: RollupResult["breakdown"] = {};
  for (const c of components) {
    const raw = scores[c.id];
    if (raw === null || raw === undefined || Number.isNaN(raw)) complete = false;
    const r = raw ?? 0;
    const clamped = Math.min(Math.max(r, 0), c.max_score);
    const weighted = c.max_score > 0 ? (clamped / c.max_score) * c.weight : 0;
    pct += weighted;
    if (c.component_type === "exam") examPct += weighted; else caPct += weighted;
    breakdown[c.id] = {
      raw: raw ?? null, max: c.max_score, weight: c.weight,
      weighted: roundTo((weighted / 100) * scale.score_max, 4),
    };
  }
  const factor = scale.score_max / 100;
  const total = roundTo(pct * factor, scale.decimals);
  const exam = roundTo(examPct * factor, scale.decimals);
  const graded = gradeForScore(scale, total);
  return { ...graded, ca_score: roundTo(total - exam, scale.decimals), exam_score: exam, complete, breakdown };
}

export interface ResultRow {
  score: number | null;
  grade_point: number | null;
  credit_units: number | null;
}

/**
 * GPA = Σ(grade_point × units) / Σ units. When every unit is 0/absent
 * (primary/secondary subjects) it falls back to the plain mean of grade points.
 */
export function gpa(rows: ResultRow[], decimals = 2): number | null {
  const graded = rows.filter((r) => r.grade_point !== null && r.grade_point !== undefined);
  if (graded.length === 0) return null;
  const units = graded.reduce((s, r) => s + (r.credit_units ?? 0), 0);
  if (units > 0) {
    const pts = graded.reduce((s, r) => s + (r.grade_point as number) * (r.credit_units ?? 0), 0);
    return roundTo(pts / units, decimals);
  }
  return roundTo(graded.reduce((s, r) => s + (r.grade_point as number), 0) / graded.length, decimals);
}

/** Mean score across subjects (K-12 "average"), in scale units. */
export function average(rows: ResultRow[], decimals = 2): number | null {
  const scored = rows.filter((r) => r.score !== null && r.score !== undefined);
  if (scored.length === 0) return null;
  return roundTo(scored.reduce((s, r) => s + (r.score as number), 0) / scored.length, decimals);
}

/** Distinction / honours class for a value (CGPA for GPA scales, average otherwise). */
export function awardFor(classes: AwardClass[], value: number | null, appliesTo: AwardClass["applies_to"]): string | null {
  if (value === null) return null;
  const match = classes
    .filter((c) => c.applies_to === appliesTo && value >= c.min_value && value <= c.max_value)
    .sort((a, b) => b.min_value - a.min_value)[0];
  return match?.label ?? null;
}

/** Competition ranking (1, 2, 2, 4) by descending value. Returns id → position. */
export function rankPositions(entries: { id: string; value: number | null }[]): Record<string, number> {
  const valid = entries.filter((e) => e.value !== null) as { id: string; value: number }[];
  const sorted = [...valid].sort((a, b) => b.value - a.value);
  const out: Record<string, number> = {};
  sorted.forEach((e, i) => {
    out[e.id] = i > 0 && e.value === sorted[i - 1].value ? out[sorted[i - 1].id] : i + 1;
  });
  return out;
}

/** "1st", "2nd", "23rd" (English) or "1er", "2e" (French). */
export function ordinal(n: number, language: "en" | "fr" = "en"): string {
  if (language === "fr") return n === 1 ? "1er" : `${n}e`;
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
