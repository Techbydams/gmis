/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * What a learner sees, per kind of institution.
 *
 * One place decides which student screens apply and what they are called:
 *  - Tertiary (university, polytechnic, college): courses, semesters, GPA,
 *    course registration, clearance, student-union elections.
 *  - School (nursery, primary, secondary): subjects, terms, report cards,
 *    fees. No course registration, GPA calculator, clearance, elections or
 *    social feed (age-safe default).
 *
 * Feature entitlements (lib/features.ts) are applied on top by the caller,
 * so a screen shows only when it fits the institution AND the school pays
 * for it. Labels come from the terminology layer (lib/terminology.ts), so
 * per-school overrides and French work without changes here.
 *
 * Future: per-stage experiences inside one combined school (a primary pupil
 * and an SS3 student in the same portal) can pass a stageKey to
 * useTerminology and a stricter `k12` profile here.
 */

import type { Terms } from "@/lib/terminology";
import type { IconName } from "@/components/ui/Icon";

const S = "/(tenant)/(student)";

export const STUDENT_ROUTES = {
  dashboard:    `${S}/dashboard`,
  academics:    `${S}/academics`,
  results:      `${S}/results`,
  reportCards:  `${S}/report-cards`,
  transcript:   `${S}/transcript`,
  timetable:    `${S}/timetable`,
  payments:     `${S}/payments`,
  courses:      `${S}/courses`,
  courseForm:   `${S}/course-form`,
  assignments:  `${S}/assignments`,
  gpa:          `${S}/gpa`,
  clearance:    `${S}/clearance`,
  chat:         `${S}/chat`,
  social:       `${S}/social`,
  voting:       `${S}/voting`,
  calendar:     `${S}/calendar`,
  ai:           `${S}/ai`,
  qr:           `${S}/qr-attendance`,
  attendance:   `${S}/attendance`,
  notifications:`${S}/notifications`,
  profile:      `${S}/profile`,
  more:         `${S}/more`,
  registration: `${S}/registration`,
  requests:     `${S}/requests`,
  progress:     `${S}/progress`,
  settings:     `${S}/settings`,
} as const;

/** Tertiary-only screens, hidden for nursery/primary/secondary learners. */
const TERTIARY_ONLY = new Set<string>([
  STUDENT_ROUTES.courses, STUDENT_ROUTES.courseForm, STUDENT_ROUTES.gpa,
  STUDENT_ROUTES.clearance, STUDENT_ROUTES.voting, STUDENT_ROUTES.social,
  STUDENT_ROUTES.transcript, STUDENT_ROUTES.qr,
  STUDENT_ROUTES.registration, STUDENT_ROUTES.requests, STUDENT_ROUTES.progress,
]);

/** School-only screens, hidden for tertiary learners (they use results + transcript). */
const SCHOOL_ONLY = new Set<string>([STUDENT_ROUTES.reportCards]);

export function isStudentRouteForSector(href: string, k12: boolean): boolean {
  return k12 ? !TERTIARY_ONLY.has(href) : !SCHOOL_ONLY.has(href);
}

/** Institution-aware label for a student route (null = keep the item's own label). */
export function studentRouteLabel(href: string, terms: Terms, k12: boolean): string | null {
  switch (href) {
    case STUDENT_ROUTES.results:     return terms.resultPlural;
    case STUDENT_ROUTES.reportCards: return k12 ? terms.resultPlural : "Report cards";
    case STUDENT_ROUTES.courses:     return terms.unitPlural;
    case STUDENT_ROUTES.payments:    return k12 ? "Fees" : "Payments";
    case STUDENT_ROUTES.gpa:         return `${terms.average} calculator`;
    default:                         return null;
  }
}

type NavLike = { label: string; href: string; icon?: any };

/**
 * Adapts the student sidebar / bottom nav to the institution:
 * removes tertiary-only screens for schools, sends "Results" to report cards
 * for schools, and relabels with the institution's words.
 */
export function adaptStudentNav<T extends NavLike>(items: T[], terms: Terms, k12: boolean, bottom = false): T[] {
  let out = items.map((item) => {
    if (k12 && item.href === STUDENT_ROUTES.results) {
      return { ...item, href: STUDENT_ROUTES.reportCards, label: terms.resultPlural } as T;
    }
    const label = studentRouteLabel(item.href, terms, k12);
    return label && item.label !== "Home" ? ({ ...item, label } as T) : item;
  }).filter((item) => isStudentRouteForSector(item.href, k12));

  // Schools: the bottom bar loses Community (social); give that slot to Fees.
  if (bottom && k12) {
    const have = new Set(out.map((i) => i.href));
    const fill: NavLike[] = [
      { label: "Fees",      icon: "nav-payments",  href: STUDENT_ROUTES.payments },
    ];
    const more = out.findIndex((i) => i.href === STUDENT_ROUTES.more);
    for (const f of fill) {
      if (out.length >= 5 || have.has(f.href)) continue;
      out.splice(more >= 0 ? more : out.length, 0, f as T);
    }
    out = out.slice(0, 5);
  }
  return out;
}

export type StudentAction = { key: string; label: string; icon: IconName; href: string };

/** Dashboard shortcuts, most-used first. The caller filters by feature entitlement. */
export function studentActions(terms: Terms, k12: boolean): StudentAction[] {
  if (k12) {
    return [
      { key: "reports",     label: terms.resultPlural,           icon: "nav-results",   href: STUDENT_ROUTES.reportCards },
      { key: "fees",        label: "Pay fees",                   icon: "nav-payments",  href: STUDENT_ROUTES.payments },
      { key: "timetable",   label: "Timetable",                  icon: "nav-timetable", href: STUDENT_ROUTES.timetable },
      { key: "assignments", label: "Assignments",                icon: "nav-clearance", href: STUDENT_ROUTES.assignments },
      { key: "calendar",    label: "School calendar",            icon: "nav-calendar",  href: STUDENT_ROUTES.calendar },
      { key: "ai",          label: "Study helper",               icon: "nav-ai",        href: STUDENT_ROUTES.ai },
    ];
  }
  return [
    { key: "results",     label: terms.resultPlural,              icon: "nav-results",   href: STUDENT_ROUTES.results },
    { key: "fees",        label: "Pay fees",                      icon: "nav-payments",  href: STUDENT_ROUTES.payments },
    { key: "register",    label: `Register ${terms.unitPlural.toLowerCase()}`, icon: "nav-courses", href: STUDENT_ROUTES.courses },
    { key: "timetable",   label: "Timetable",                     icon: "nav-timetable", href: STUDENT_ROUTES.timetable },
    { key: "assignments", label: "Assignments",                   icon: "nav-clearance", href: STUDENT_ROUTES.assignments },
    { key: "gpa",         label: `${terms.average} calculator`,   icon: "nav-gpa",       href: STUDENT_ROUTES.gpa },
    { key: "voting",      label: "Elections",                     icon: "nav-voting",    href: STUDENT_ROUTES.voting },
    { key: "clearance",   label: "Clearance",                     icon: "nav-clearance", href: STUDENT_ROUTES.clearance },
  ];
}

/** "second" → "Second Semester", "First Term" stays as is. */
export function periodLabel(raw: string | null | undefined, terms: Terms): string | null {
  if (!raw) return null;
  const v = String(raw).trim();
  const word = v.charAt(0).toUpperCase() + v.slice(1);
  return /^(first|second|third|1st|2nd|3rd)$/i.test(v) ? `${word} ${terms.period}` : word;
}

/** "200 Level" for tertiary, the class name as stored (e.g. "JSS 1") for schools. */
export function cohortLabel(level: string | null | undefined, terms: Terms, k12: boolean): string | null {
  if (!level) return null;
  // University-style numeric levels ("100") mean nothing to a pupil; the class name is shown instead.
  if (k12) return /^\d+$/.test(String(level)) ? null : String(level);
  return /^\d+$/.test(String(level)) ? `${level} ${terms.cohort}` : String(level);
}
