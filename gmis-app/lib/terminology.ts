/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Adaptive terminology (Phase 2).
 *
 * One codebase serves universities, polytechnics, nursery/primary and secondary
 * schools in English and French. Screens ask for a *concept* ("learner",
 * "unit", "period") and get the word that institution uses ("Pupil",
 * "Subject", "Term" / "Élève", "Matière", "Trimestre").
 *
 * Resolution order (later wins):
 *   1. sector defaults for the institution category
 *   2. stage overrides (e.g. "Pupil" in Primary inside a combined school)
 *   3. institution terminology_overrides from org_settings
 */

export type TermKey =
  | "learner" | "learnerPlural"
  | "educator" | "educatorPlural"
  | "unit" | "unitPlural"
  | "period" | "periodPlural"
  | "cycle" | "cyclePlural"
  | "division" | "divisionPlural"
  | "cohort" | "cohortPlural"
  | "section" | "sectionPlural"
  | "identifier"
  | "average"
  | "result" | "resultPlural"
  | "head";

export type Terms = Record<TermKey, string>;
export type TermLanguage = "en" | "fr";

type Sector =
  | "university" | "polytechnic" | "college_of_education"
  | "k12" | "early_years" | "primary" | "secondary"
  | "vocational";

const EN: Record<Sector, Terms> = {
  university: {
    learner: "Student", learnerPlural: "Students",
    educator: "Lecturer", educatorPlural: "Lecturers",
    unit: "Course", unitPlural: "Courses",
    period: "Semester", periodPlural: "Semesters",
    cycle: "Session", cyclePlural: "Sessions",
    division: "Department", divisionPlural: "Departments",
    cohort: "Level", cohortPlural: "Levels",
    section: "Group", sectionPlural: "Groups",
    identifier: "Matric number",
    average: "GPA",
    result: "Result", resultPlural: "Results",
    head: "Vice-Chancellor",
  },
  polytechnic: {
    learner: "Student", learnerPlural: "Students",
    educator: "Lecturer", educatorPlural: "Lecturers",
    unit: "Course", unitPlural: "Courses",
    period: "Semester", periodPlural: "Semesters",
    cycle: "Session", cyclePlural: "Sessions",
    division: "Department", divisionPlural: "Departments",
    cohort: "Level", cohortPlural: "Levels",
    section: "Group", sectionPlural: "Groups",
    identifier: "Matric number",
    average: "GPA",
    result: "Result", resultPlural: "Results",
    head: "Rector",
  },
  college_of_education: {
    learner: "Student", learnerPlural: "Students",
    educator: "Lecturer", educatorPlural: "Lecturers",
    unit: "Course", unitPlural: "Courses",
    period: "Semester", periodPlural: "Semesters",
    cycle: "Session", cyclePlural: "Sessions",
    division: "School", divisionPlural: "Schools",
    cohort: "Level", cohortPlural: "Levels",
    section: "Group", sectionPlural: "Groups",
    identifier: "Matric number",
    average: "GPA",
    result: "Result", resultPlural: "Results",
    head: "Provost",
  },
  k12: {
    learner: "Student", learnerPlural: "Students",
    educator: "Teacher", educatorPlural: "Teachers",
    unit: "Subject", unitPlural: "Subjects",
    period: "Term", periodPlural: "Terms",
    cycle: "Academic year", cyclePlural: "Academic years",
    division: "Section", divisionPlural: "Sections",
    cohort: "Class", cohortPlural: "Classes",
    section: "Arm", sectionPlural: "Arms",
    identifier: "Admission number",
    average: "Average",
    result: "Report card", resultPlural: "Report cards",
    head: "Principal",
  },
  early_years: {
    learner: "Pupil", learnerPlural: "Pupils",
    educator: "Teacher", educatorPlural: "Teachers",
    unit: "Learning area", unitPlural: "Learning areas",
    period: "Term", periodPlural: "Terms",
    cycle: "Academic year", cyclePlural: "Academic years",
    division: "Section", divisionPlural: "Sections",
    cohort: "Class", cohortPlural: "Classes",
    section: "Arm", sectionPlural: "Arms",
    identifier: "Admission number",
    average: "Overall",
    result: "Report card", resultPlural: "Report cards",
    head: "Head Teacher",
  },
  primary: {
    learner: "Pupil", learnerPlural: "Pupils",
    educator: "Teacher", educatorPlural: "Teachers",
    unit: "Subject", unitPlural: "Subjects",
    period: "Term", periodPlural: "Terms",
    cycle: "Academic year", cyclePlural: "Academic years",
    division: "Section", divisionPlural: "Sections",
    cohort: "Class", cohortPlural: "Classes",
    section: "Arm", sectionPlural: "Arms",
    identifier: "Admission number",
    average: "Average",
    result: "Report card", resultPlural: "Report cards",
    head: "Head Teacher",
  },
  secondary: {
    learner: "Student", learnerPlural: "Students",
    educator: "Teacher", educatorPlural: "Teachers",
    unit: "Subject", unitPlural: "Subjects",
    period: "Term", periodPlural: "Terms",
    cycle: "Academic year", cyclePlural: "Academic years",
    division: "Department", divisionPlural: "Departments",
    cohort: "Class", cohortPlural: "Classes",
    section: "Arm", sectionPlural: "Arms",
    identifier: "Admission number",
    average: "Average",
    result: "Report card", resultPlural: "Report cards",
    head: "Principal",
  },
  vocational: {
    learner: "Trainee", learnerPlural: "Trainees",
    educator: "Instructor", educatorPlural: "Instructors",
    unit: "Module", unitPlural: "Modules",
    period: "Cycle", periodPlural: "Cycles",
    cycle: "Programme year", cyclePlural: "Programme years",
    division: "Trade", divisionPlural: "Trades",
    cohort: "Level", cohortPlural: "Levels",
    section: "Group", sectionPlural: "Groups",
    identifier: "Trainee ID",
    average: "Average",
    result: "Result", resultPlural: "Results",
    head: "Director",
  },
};

const FR: Record<Sector, Terms> = {
  university: {
    learner: "Étudiant", learnerPlural: "Étudiants",
    educator: "Enseignant", educatorPlural: "Enseignants",
    unit: "Unité d'enseignement", unitPlural: "Unités d'enseignement",
    period: "Semestre", periodPlural: "Semestres",
    cycle: "Année académique", cyclePlural: "Années académiques",
    division: "Département", divisionPlural: "Départements",
    cohort: "Niveau", cohortPlural: "Niveaux",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Résultat", resultPlural: "Résultats",
    head: "Recteur",
  },
  polytechnic: {
    learner: "Étudiant", learnerPlural: "Étudiants",
    educator: "Enseignant", educatorPlural: "Enseignants",
    unit: "Cours", unitPlural: "Cours",
    period: "Semestre", periodPlural: "Semestres",
    cycle: "Année académique", cyclePlural: "Années académiques",
    division: "Département", divisionPlural: "Départements",
    cohort: "Niveau", cohortPlural: "Niveaux",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Résultat", resultPlural: "Résultats",
    head: "Directeur",
  },
  college_of_education: {
    learner: "Étudiant", learnerPlural: "Étudiants",
    educator: "Enseignant", educatorPlural: "Enseignants",
    unit: "Cours", unitPlural: "Cours",
    period: "Semestre", periodPlural: "Semestres",
    cycle: "Année académique", cyclePlural: "Années académiques",
    division: "École", divisionPlural: "Écoles",
    cohort: "Niveau", cohortPlural: "Niveaux",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Résultat", resultPlural: "Résultats",
    head: "Directeur",
  },
  k12: {
    learner: "Élève", learnerPlural: "Élèves",
    educator: "Enseignant", educatorPlural: "Enseignants",
    unit: "Matière", unitPlural: "Matières",
    period: "Trimestre", periodPlural: "Trimestres",
    cycle: "Année scolaire", cyclePlural: "Années scolaires",
    division: "Section", divisionPlural: "Sections",
    cohort: "Classe", cohortPlural: "Classes",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Bulletin", resultPlural: "Bulletins",
    head: "Directeur",
  },
  early_years: {
    learner: "Élève", learnerPlural: "Élèves",
    educator: "Enseignant", educatorPlural: "Enseignants",
    unit: "Domaine d'apprentissage", unitPlural: "Domaines d'apprentissage",
    period: "Trimestre", periodPlural: "Trimestres",
    cycle: "Année scolaire", cyclePlural: "Années scolaires",
    division: "Section", divisionPlural: "Sections",
    cohort: "Classe", cohortPlural: "Classes",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Appréciation",
    result: "Bulletin", resultPlural: "Bulletins",
    head: "Directeur",
  },
  primary: {
    learner: "Élève", learnerPlural: "Élèves",
    educator: "Enseignant", educatorPlural: "Enseignants",
    unit: "Matière", unitPlural: "Matières",
    period: "Trimestre", periodPlural: "Trimestres",
    cycle: "Année scolaire", cyclePlural: "Années scolaires",
    division: "Section", divisionPlural: "Sections",
    cohort: "Classe", cohortPlural: "Classes",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Bulletin", resultPlural: "Bulletins",
    head: "Directeur",
  },
  secondary: {
    learner: "Élève", learnerPlural: "Élèves",
    educator: "Professeur", educatorPlural: "Professeurs",
    unit: "Matière", unitPlural: "Matières",
    period: "Trimestre", periodPlural: "Trimestres",
    cycle: "Année scolaire", cyclePlural: "Années scolaires",
    division: "Département", divisionPlural: "Départements",
    cohort: "Classe", cohortPlural: "Classes",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Bulletin", resultPlural: "Bulletins",
    head: "Proviseur",
  },
  vocational: {
    learner: "Apprenant", learnerPlural: "Apprenants",
    educator: "Formateur", educatorPlural: "Formateurs",
    unit: "Module", unitPlural: "Modules",
    period: "Cycle", periodPlural: "Cycles",
    cycle: "Année de formation", cyclePlural: "Années de formation",
    division: "Filière", divisionPlural: "Filières",
    cohort: "Niveau", cohortPlural: "Niveaux",
    section: "Groupe", sectionPlural: "Groupes",
    identifier: "Matricule",
    average: "Moyenne",
    result: "Résultat", resultPlural: "Résultats",
    head: "Directeur",
  },
};

/** Map an institution category or stage key to a terminology sector. */
export function sectorFor(categoryOrStage: string | null | undefined): Sector {
  const k = (categoryOrStage || "").toLowerCase();
  if (["polytechnic", "nd", "hnd"].includes(k)) return "polytechnic";
  if (["college_of_education", "coe", "nce"].includes(k)) return "college_of_education";
  if (["vocational", "professional"].includes(k)) return "vocational";
  if (["nursery", "eyfs", "prek", "maternelle", "k12_early", "early_childhood"].includes(k)) return "early_years";
  if (["primary", "primaire", "elementary", "k12_primary"].includes(k)) return "primary";
  if (["junior_secondary", "senior_secondary", "secondary", "college", "lycee", "middle", "high", "sixth_form", "k12_secondary"].includes(k)) return "secondary";
  if (["combined_k12", "k12", "school"].includes(k)) return "k12";
  return "university";
}

const TERM_KEYS = new Set<string>(Object.keys(EN.university));
const TERM_ALIASES: Record<string, TermKey> = { subdivision: "section", subject: "unit", course: "unit" };

/**
 * Resolve the full terminology for an institution.
 * @param category  org_settings.institution_category
 * @param language  active UI language
 * @param stageKey  optional active stage (e.g. "primary" inside a combined school)
 * @param overrides org_settings.terminology_overrides (flat {termKey: word} or {lang: {termKey: word}})
 */
export function resolveTerms(
  category: string | null | undefined,
  language: TermLanguage = "en",
  stageKey?: string | null,
  overrides?: Record<string, unknown> | null,
): Terms {
  const dict = language === "fr" ? FR : EN;
  const base = { ...dict[sectorFor(category)] };
  if (stageKey) Object.assign(base, dict[sectorFor(stageKey)]);

  if (overrides && typeof overrides === "object") {
    const scoped = (overrides as Record<string, unknown>)[language];
    const source = scoped && typeof scoped === "object" ? (scoped as Record<string, unknown>) : overrides;
    for (const [rawKey, v] of Object.entries(source)) {
      const k = TERM_ALIASES[rawKey] ?? rawKey; // template seeds use "subdivision" for arms
      if (TERM_KEYS.has(k) && typeof v === "string" && v.trim()) {
        (base as Record<string, string>)[k] = v.trim();
      }
    }
  }
  return base;
}

/** True when the institution runs any nursery/primary/secondary stage. */
export function isK12(category: string | null | undefined): boolean {
  const s = sectorFor(category);
  return s === "k12" || s === "early_years" || s === "primary" || s === "secondary";
}
