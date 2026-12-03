/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// AC-3.1 multi-scale accuracy. Run: node --test --experimental-strip-types lib/grading/engine.test.ts
// (Same fixtures are asserted against the SQL evaluator in migrations/phase3/tests.)

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gradeForScore, rollup, gpa, average, awardFor, rankPositions, ordinal, roundTo,
} from "./engine.ts";
import { SCALE_PRESETS as S, BLUEPRINT_PRESETS as B, AWARD_PRESETS as A } from "./catalog.ts";

const g = (code: string, score: number) => {
  const r = gradeForScore(S[code], score);
  return [r.label, r.grade_point, r.is_pass];
};

test("5.0 GPA (Nigerian university)", () => {
  assert.deepEqual(g("ng_university_5", 70), ["A", 5, true]);
  assert.deepEqual(g("ng_university_5", 69), ["B", 4, true]);
  assert.deepEqual(g("ng_university_5", 69.5), ["A", 5, true]);   // 0 decimals: 69.5 rounds to 70
  assert.deepEqual(g("ng_university_5", 45), ["D", 2, true]);
  assert.deepEqual(g("ng_university_5", 40), ["E", 1, true]);
  assert.deepEqual(g("ng_university_5", 39), ["F", 0, false]);
  assert.deepEqual(g("ng_university_5", 0), ["F", 0, false]);
  assert.deepEqual(g("ng_university_5", 100), ["A", 5, true]);
});

test("4.0 GPA (US)", () => {
  assert.deepEqual(g("us_gpa_4", 90), ["A", 4, true]);
  assert.deepEqual(g("us_gpa_4", 89), ["B", 3, true]);
  assert.deepEqual(g("us_gpa_4", 60), ["D", 1, true]);
  assert.deepEqual(g("us_gpa_4", 59), ["F", 0, false]);
});

test("Percentage A–F (no grade points)", () => {
  assert.deepEqual(g("percentage_af", 72), ["A", null, true]);
  assert.deepEqual(g("percentage_af", 44), ["E", null, true]);
  assert.deepEqual(g("percentage_af", 12), ["F", null, false]);
});

test("WAEC A1–F9", () => {
  assert.deepEqual(g("waec_a1_f9", 75), ["A1", 5, true]);
  assert.deepEqual(g("waec_a1_f9", 74), ["B2", 4.5, true]);
  assert.deepEqual(g("waec_a1_f9", 60), ["C4", 3.5, true]);
  assert.deepEqual(g("waec_a1_f9", 50), ["C6", 2.5, true]);
  assert.deepEqual(g("waec_a1_f9", 44), ["E8", 1, true]);
  assert.deepEqual(g("waec_a1_f9", 39), ["F9", 0, false]);
});

test("French /20 with mentions", () => {
  assert.deepEqual(g("fr_sur_20", 16), ["Très bien", null, true]);
  assert.deepEqual(g("fr_sur_20", 15.99), ["Bien", null, true]);
  assert.deepEqual(g("fr_sur_20", 12.5), ["Assez bien", null, true]);
  assert.deepEqual(g("fr_sur_20", 10), ["Passable", null, true]);
  assert.deepEqual(g("fr_sur_20", 9.99), ["Insuffisant", null, false]);
  assert.deepEqual(g("fr_sur_20", 25), ["Très bien", null, true]); // clamped to /20
});

test("Competency rubric", () => {
  assert.deepEqual(g("competency_3", 85), ["Exceeding", null, true]);
  assert.deepEqual(g("competency_3", 60), ["Meeting", null, true]);
  assert.deepEqual(g("competency_3", 30), ["Emerging", null, false]);
});

test("Pass / Fail", () => {
  assert.deepEqual(g("pass_fail", 50), ["Pass", null, true]);
  assert.deepEqual(g("pass_fail", 49), ["Fail", null, false]);
});

test("CA 40 + Exam 60 rollup reproduces legacy ESTAM totals exactly", () => {
  const r = rollup({ components: B.ca40_exam60.components, scores: { ca: 28, exam: 47 }, scale: S.ng_university_5 });
  assert.equal(r.score, 75);
  assert.equal(r.ca_score, 28);
  assert.equal(r.exam_score, 47);
  assert.equal(r.label, "A");
  assert.equal(r.grade_point, 5);
  assert.equal(r.complete, true);
});

test("K-12 weighted blueprint (HW10 + Test20 + Mid20 + Exam50, exam marked /100)", () => {
  const r = rollup({
    components: B.k12_term.components,
    scores: { homework: 8, test: 15, midterm: 14, exam: 62 },
    scale: S.waec_a1_f9,
  });
  // 8 + 15 + 14 + 62*0.5 = 68 → B3
  assert.equal(r.score, 68);
  assert.equal(r.exam_score, 31);
  assert.equal(r.ca_score, 37);
  assert.equal(r.label, "B3");
});

test("French devoirs/composition rolls up on /20", () => {
  const r = rollup({
    components: B.fr_devoirs_composition.components,
    scores: { devoir1: 14, devoir2: 12, composition: 15 },
    scale: S.fr_sur_20,
  });
  // 14*.25 + 12*.25 + 15*.5 = 14.0 /20 → Bien
  assert.equal(r.score, 14);
  assert.equal(r.label, "Bien");
});

test("Missing components count as zero and flag incomplete", () => {
  const r = rollup({ components: B.ca40_exam60.components, scores: { ca: 30 }, scale: S.ng_university_5 });
  assert.equal(r.score, 30);
  assert.equal(r.complete, false);
  assert.equal(r.label, "F");
});

test("GPA weighting and unit-less fallback", () => {
  assert.equal(gpa([
    { score: 75, grade_point: 5, credit_units: 3 },
    { score: 55, grade_point: 3, credit_units: 2 },
  ]), 4.2);
  assert.equal(gpa([
    { score: 75, grade_point: 5, credit_units: 0 },
    { score: 62, grade_point: 3.5, credit_units: 0 },
  ]), 4.25);
  assert.equal(gpa([]), null);
  assert.equal(average([{ score: 70, grade_point: null, credit_units: 0 }, { score: 81, grade_point: null, credit_units: 0 }]), 75.5);
});

test("Distinctions / honours", () => {
  assert.equal(awardFor(A.ng_degree_classes, 4.62, "cumulative"), "First Class");
  assert.equal(awardFor(A.ng_degree_classes, 3.5, "cumulative"), "Second Class (Upper)");
  assert.equal(awardFor(A.ng_degree_classes, 0.9, "cumulative"), null);
  assert.equal(awardFor(A.k12_distinction, 75.5, "period"), "Distinction");
  assert.equal(awardFor(A.fr_mentions, 14.2, "period"), "Tableau d'honneur");
});

test("Competition ranking and ordinals", () => {
  const pos = rankPositions([
    { id: "a", value: 80 }, { id: "b", value: 92 }, { id: "c", value: 80 }, { id: "d", value: 70 }, { id: "e", value: null },
  ]);
  assert.deepEqual(pos, { b: 1, a: 2, c: 2, d: 4 });
  assert.equal(ordinal(1), "1st");
  assert.equal(ordinal(22), "22nd");
  assert.equal(ordinal(13), "13th");
  assert.equal(ordinal(1, "fr"), "1er");
  assert.equal(ordinal(3, "fr"), "3e");
});

test("Rounding is half-up", () => {
  assert.equal(roundTo(2.675, 2), 2.68);
  assert.equal(roundTo(69.5, 0), 70);
});
