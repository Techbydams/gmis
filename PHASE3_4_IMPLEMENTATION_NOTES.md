# Phase 3 & 4 — Implementation Notes (2026-12-04)

## Grading engine (migration 0007)
- **Scales:** `grading_scales` holds the type (gpa, letter, percentage, points, competency or pass_fail), `score_max` (100 or 20), `point_max`, pass mark, rounding decimals and `show_class_rank`. `grading_scale_bands` holds the bands.
- **Band rule:** a score takes the highest band whose `min_score` is at or below the score after rounding. Scores below every band take the lowest band. The same rule is implemented in `lib/grading/engine.ts`.
- **Assessment structures:** `assessment_blueprints` and `assessment_components` hold weighted components. Weights must total 100, and each component has its own "marked out of".
- **Which scale or structure applies:** the subject's own setting, otherwise its stage's default, otherwise the school default.
- **Score entry:** `submit_assessment_scores` checks permissions and locks, stores component scores, rolls them up into `results` (and still fills the legacy session and semester text), and locks results on finalize.
- **ESTAM parity:** a default scale is built from the school's `grading_system`, with a CA 40 + Exam 60 structure, so totals and grades are unchanged.
- **Distinctions:** `award_classes` per scale. `cumulative` ones apply to CGPA (degree classes); `period` ones apply to the term average.
- **Presets** (`lib/grading/catalog.ts`): 5.0 university, US 4.0, percentage A–F, WAEC A1–F9, French /20 with mentions, competency rubric, pass/fail. Structures: CA40+Exam60, K-12 term (HW10, Test20, Mid20, Exam50) and French devoirs + composition.

## Report cards and promotions (migration 0008)
- **Snapshot:** a report card captures, per class and term:
  - subjects with their component breakdown;
  - total, average and GPA;
  - attendance within the term dates;
  - distinction;
  - comments and conduct ratings (1–5).
- **Who does what:** class teachers generate cards and write their own comment. Admins write the head's comment, set the next-term date and publish.
- **Positions:** shown only when rankings are on for the school **and** the scale shows ranks. Ties are ranked 1, 2, 2, 4.
- **Promotion rules:** chosen by level, then stage, then a global rule.
  - Basis: average, GPA or CGPA, plus an optional maximum number of failed subjects.
  - Failing leads to repeat, probation or conditional promotion, with an optional probation band.
  - Students on a terminal level, or with no next level, graduate.
- **Promotion run:** `preview_promotions` suggests an outcome and next class for each student. The admin can override any of them, then `commit_promotions` creates next-year placements and writes to the append-only `student_progression_logs`.

## K-12 operations (migration 0009)
- **Timetable clashes:** a trigger blocks two slots that share a room, teacher or class when their times overlap in the same period. `bulk_upsert_timetable` reports errors row by row.
- **Capacity:** placing a student in a full class is blocked. An admin can override deliberately through `assign_student_enrollment(..., p_override_capacity => true)`.
- **Assignments:** stored in a private storage bucket, under `assignments/{id}/brief` for the teacher's brief and `assignments/{id}/{student_id}` for each student's files.
  - Students submit through `submit_assignment`.
  - Teachers grade through `grade_submission`, which can feed an assessment component; the result then rolls up through the normal scoring path.
- **Teacher access:** `lecturer_can_grade`, `can_manage_assignment` and `get_course_roster` limit allocated teachers to their own class sections (AC-4.2).

## Tests
- `lib/grading/engine.test.ts` (15 tests).
- `migrations/phase2/tests/verify_0006_*`, `phase3/tests/verify_0007_*`, `verify_0008_*` and `phase4/tests/verify_0009_*`.
- All of these run inside `scripts/integration/run_integrated_staging.ps1`.
