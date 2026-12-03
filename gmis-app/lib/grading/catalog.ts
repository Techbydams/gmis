/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Reference grading scales, blueprints and distinctions. Used as presets in
 * the Grading Studio and as fixtures for the engine tests (AC-3.1). The SQL
 * migration 0007 seeds the same values (keep both in sync).
 */

import type { GradingScale, AssessmentComponent, AwardClass } from "./engine";

const band = (label: string, min: number, max: number, gp: number | null, remark: string, pass = true) =>
  ({ label, min_score: min, max_score: max, grade_point: gp, remark, is_pass: pass });

export const SCALE_PRESETS: Record<string, GradingScale> = {
  ng_university_5: {
    code: "ng_university_5", name: "Nigerian university (5.0 GPA)", scale_type: "gpa",
    score_max: 100, point_max: 5, pass_mark: 40, decimals: 0, show_class_rank: false,
    bands: [
      band("A", 70, 100, 5, "Excellent"), band("B", 60, 69, 4, "Very good"), band("C", 50, 59, 3, "Good"),
      band("D", 45, 49, 2, "Fair"), band("E", 40, 44, 1, "Pass"), band("F", 0, 39, 0, "Fail", false),
    ],
  },
  us_gpa_4: {
    code: "us_gpa_4", name: "US 4.0 GPA", scale_type: "gpa",
    score_max: 100, point_max: 4, pass_mark: 60, decimals: 0, show_class_rank: false,
    bands: [
      band("A", 90, 100, 4, "Excellent"), band("B", 80, 89, 3, "Good"), band("C", 70, 79, 2, "Satisfactory"),
      band("D", 60, 69, 1, "Passing"), band("F", 0, 59, 0, "Failing", false),
    ],
  },
  percentage_af: {
    code: "percentage_af", name: "Primary percentage (A–F)", scale_type: "percentage",
    score_max: 100, point_max: null, pass_mark: 40, decimals: 0, show_class_rank: false,
    bands: [
      band("A", 70, 100, null, "Excellent"), band("B", 60, 69, null, "Very good"), band("C", 50, 59, null, "Good"),
      band("D", 45, 49, null, "Fair"), band("E", 40, 44, null, "Pass"), band("F", 0, 39, null, "Fail", false),
    ],
  },
  waec_a1_f9: {
    code: "waec_a1_f9", name: "WAEC style (A1–F9)", scale_type: "letter",
    score_max: 100, point_max: 5, pass_mark: 40, decimals: 0, show_class_rank: false,
    bands: [
      band("A1", 75, 100, 5, "Excellent"), band("B2", 70, 74, 4.5, "Very good"), band("B3", 65, 69, 4, "Good"),
      band("C4", 60, 64, 3.5, "Credit"), band("C5", 55, 59, 3, "Credit"), band("C6", 50, 54, 2.5, "Credit"),
      band("D7", 45, 49, 2, "Pass"), band("E8", 40, 44, 1, "Pass"), band("F9", 0, 39, 0, "Fail", false),
    ],
  },
  fr_sur_20: {
    code: "fr_sur_20", name: "Barème sur 20 (mentions)", scale_type: "points",
    score_max: 20, point_max: null, pass_mark: 10, decimals: 2, show_class_rank: false,
    bands: [
      band("Très bien", 16, 20, null, "Félicitations"), band("Bien", 14, 15.99, null, "Encouragements"),
      band("Assez bien", 12, 13.99, null, "Satisfaisant"), band("Passable", 10, 11.99, null, "Passable"),
      band("Insuffisant", 0, 9.99, null, "Doit fournir plus d'efforts", false),
    ],
  },
  competency_3: {
    code: "competency_3", name: "Early years competency rubric", scale_type: "competency",
    score_max: 100, point_max: null, pass_mark: 40, decimals: 0, show_class_rank: false,
    bands: [
      band("Exceeding", 75, 100, null, "Exceeding expectations"),
      band("Meeting", 40, 74, null, "Meeting expectations"),
      band("Emerging", 0, 39, null, "Emerging", false),
    ],
  },
  pass_fail: {
    code: "pass_fail", name: "Pass / Fail", scale_type: "pass_fail",
    score_max: 100, point_max: null, pass_mark: 50, decimals: 0, show_class_rank: false,
    bands: [band("Pass", 50, 100, null, "Pass"), band("Fail", 0, 49, null, "Fail", false)],
  },
};

const comp = (id: string, name: string, weight: number, max: number, type: AssessmentComponent["component_type"]): AssessmentComponent =>
  ({ id, code: id, name, weight, max_score: max, component_type: type });

export const BLUEPRINT_PRESETS: Record<string, { name: string; components: AssessmentComponent[] }> = {
  ca40_exam60: {
    name: "Continuous assessment 40 + Exam 60",
    components: [comp("ca", "Continuous assessment", 40, 40, "ca"), comp("exam", "Examination", 60, 60, "exam")],
  },
  k12_term: {
    name: "Term: HW 10 + Test 20 + Midterm 20 + Exam 50",
    components: [
      comp("homework", "Homework", 10, 10, "assignment"), comp("test", "Class test", 20, 20, "test"),
      comp("midterm", "Mid-term", 20, 20, "test"), comp("exam", "Examination", 50, 100, "exam"),
    ],
  },
  fr_devoirs_composition: {
    name: "Devoirs 25 + 25, Composition 50 (/20)",
    components: [
      comp("devoir1", "Devoir 1", 25, 20, "test"), comp("devoir2", "Devoir 2", 25, 20, "test"),
      comp("composition", "Composition", 50, 20, "exam"),
    ],
  },
  observation: {
    name: "Observation rubric",
    components: [comp("observation", "Teacher observation", 100, 100, "observation")],
  },
};

export const AWARD_PRESETS: Record<string, AwardClass[]> = {
  ng_degree_classes: [
    { label: "First Class", min_value: 4.5, max_value: 5, applies_to: "cumulative" },
    { label: "Second Class (Upper)", min_value: 3.5, max_value: 4.49, applies_to: "cumulative" },
    { label: "Second Class (Lower)", min_value: 2.4, max_value: 3.49, applies_to: "cumulative" },
    { label: "Third Class", min_value: 1.5, max_value: 2.39, applies_to: "cumulative" },
    { label: "Pass", min_value: 1, max_value: 1.49, applies_to: "cumulative" },
  ],
  k12_distinction: [
    { label: "Distinction", min_value: 75, max_value: 100, applies_to: "period" },
    { label: "Credit", min_value: 60, max_value: 74.99, applies_to: "period" },
    { label: "Pass", min_value: 40, max_value: 59.99, applies_to: "period" },
  ],
  fr_mentions: [
    { label: "Tableau d'honneur avec félicitations", min_value: 16, max_value: 20, applies_to: "period" },
    { label: "Tableau d'honneur", min_value: 14, max_value: 15.99, applies_to: "period" },
    { label: "Encouragements", min_value: 12, max_value: 13.99, applies_to: "period" },
  ],
};
