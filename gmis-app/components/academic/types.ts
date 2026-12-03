/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Row shapes for the Phase 2 academic structure tables (column names per migration 0003/0006).

export interface Stage {
  id: string;
  stage_key: string;
  name: string;
  short_label: string | null;
  age_tier: "early_childhood" | "child" | "teen" | "adult";
  sort_order: number;
  is_active: boolean;
}

export interface Level {
  id: string;
  stage_id: string;
  level_code: string;
  name: string;
  sequence_order: number;
  is_terminal: boolean;
  is_active: boolean;
  next_level_id: string | null;
}

export interface Session {
  id: string;
  name: string;
  start_year: number;
  end_year: number;
  is_current: boolean;
}

export interface ClassSection {
  id: string;
  academic_session_id: string;
  stage_id: string | null;
  level_id: string;
  division_id: string | null;
  section_code: string;
  name: string;
  capacity: number | null;
  homeroom_teacher_id: string | null;
  room_label: string | null;
  is_active: boolean;
  next_class_section_id: string | null;
}

export interface TeacherLite {
  id: string;
  full_name: string;
  is_active: boolean;
}

export interface LearningUnit {
  id: string;
  course_code: string;
  course_name: string;
  unit_type: string | null;
  enrollment_mode: string | null;
  stage_id: string | null;
  level_id: string | null;
  credit_units: number | null;
  is_compulsory: boolean | null;
  lecturer_id: string | null;
  is_active: boolean;
}
