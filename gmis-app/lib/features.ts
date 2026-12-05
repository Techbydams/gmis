/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import type { TenantInfo } from "@/types";

export const FEATURE_KEYS = {
  RESULTS:            "results",
  TIMETABLE:          "timetable",
  PAYMENTS:           "essa_fee_payment",
  COURSES:            "semester_reg",
  GPA:                "gpa_calculator",
  CLEARANCE:          "clearance",
  CHAT:               "chat_system",
  SOCIAL:             "social_feed",
  VOTING:             "voting_system",
  CALENDAR:           "academic_calendar",
  AI:                 "ai_assistant",
  ATTENDANCE:         "attendance",
  PARENT_PORTAL:      "parent_portal",
  ADMIN_DASHBOARD:    "admin_dashboard",
  STUDENT_PROFILES:   "student_profiles",
  BULK_UPLOAD:        "bulk_upload",
  STUDENT_APPROVALS:  "student_approvals",
  COURSE_MANAGEMENT:  "course_management",
  RESULT_RELEASE:     "result_release",
  ID_CARDS:           "id_card_gen",
  PAYSTACK_CONFIG:    "paystack_config",
  FEE_STRUCTURE:      "fee_structure",
  LECTURER_MGMT:      "lecturer_mgmt",
  NEWS_UPDATES:       "news_updates",
  LECTURER_DASHBOARD: "lecturer_dashboard",
  RESULT_UPLOAD:      "result_upload",
  STUDENT_VIEW:       "student_view",
  HANDOUTS:           "handout_payment",
} as const;

/** Maps route hrefs (including group-stripped paths) to Master DB feature keys. */
export const ROUTE_FEATURE_MAP: Record<string, string> = {
  // Student
  "/(tenant)/(student)/results":     FEATURE_KEYS.RESULTS,
  "/(tenant)/(student)/report-cards": FEATURE_KEYS.RESULTS,
  "/(tenant)/(student)/transcript":  FEATURE_KEYS.RESULTS,
  "/(tenant)/(student)/timetable":   FEATURE_KEYS.TIMETABLE,
  "/(tenant)/(student)/payments":    FEATURE_KEYS.PAYMENTS,
  "/(tenant)/(student)/courses":     FEATURE_KEYS.COURSES,
  "/(tenant)/(student)/registration": FEATURE_KEYS.COURSES,
  "/(tenant)/(student)/requests":    FEATURE_KEYS.COURSES,
  "/(tenant)/(student)/progress":    FEATURE_KEYS.COURSES,
  "/(tenant)/(student)/course-form": FEATURE_KEYS.COURSES,
  "/(tenant)/(student)/gpa":         FEATURE_KEYS.GPA,
  "/(tenant)/(student)/clearance":   FEATURE_KEYS.CLEARANCE,
  "/(tenant)/(student)/chat":        FEATURE_KEYS.CHAT,
  "/(tenant)/(student)/social":      FEATURE_KEYS.SOCIAL,
  "/(tenant)/(student)/voting":      FEATURE_KEYS.VOTING,
  "/(tenant)/(student)/calendar":    FEATURE_KEYS.CALENDAR,
  "/(tenant)/(student)/ai":          FEATURE_KEYS.AI,
  "/(tenant)/(student)/qr-attendance": FEATURE_KEYS.ATTENDANCE,
  "/(tenant)/(student)/attendance":  FEATURE_KEYS.ATTENDANCE,
  // Lecturer
  "/(tenant)/(lecturer)/dashboard":  FEATURE_KEYS.LECTURER_DASHBOARD,
  "/(tenant)/(lecturer)/courses":    FEATURE_KEYS.COURSE_MANAGEMENT,
  "/(tenant)/(lecturer)/students":   FEATURE_KEYS.STUDENT_VIEW,
  "/(tenant)/(lecturer)/results":    FEATURE_KEYS.RESULT_UPLOAD,
  "/(tenant)/(lecturer)/my-class":   FEATURE_KEYS.RESULT_UPLOAD,
  "/(tenant)/(lecturer)/advising":   FEATURE_KEYS.COURSES,
  "/(tenant)/(lecturer)/assignments": FEATURE_KEYS.COURSE_MANAGEMENT,
  "/(tenant)/(lecturer)/attendance": FEATURE_KEYS.ATTENDANCE,
  "/(tenant)/(lecturer)/handouts":   FEATURE_KEYS.HANDOUTS,
  "/(tenant)/(lecturer)/timetable":  FEATURE_KEYS.TIMETABLE,
  // Admin
  "/(tenant)/(admin)/approvals":     FEATURE_KEYS.STUDENT_APPROVALS,
  "/(tenant)/(admin)/registration-setup":     FEATURE_KEYS.COURSES,
  "/(tenant)/(admin)/registration-approvals": FEATURE_KEYS.COURSES,
  "/(tenant)/(admin)/students":      FEATURE_KEYS.STUDENT_PROFILES,
  "/(tenant)/(admin)/bulk-import":   FEATURE_KEYS.BULK_UPLOAD,
  "/(tenant)/(admin)/academic":      FEATURE_KEYS.COURSE_MANAGEMENT,
  "/(tenant)/(admin)/structure":     FEATURE_KEYS.COURSE_MANAGEMENT,
  "/(tenant)/(admin)/results":       FEATURE_KEYS.RESULT_RELEASE,
  "/(tenant)/(admin)/report-cards":  FEATURE_KEYS.RESULT_RELEASE,
  "/(tenant)/(admin)/promotions":    FEATURE_KEYS.RESULT_RELEASE,
  "/(tenant)/(admin)/allocations":   FEATURE_KEYS.COURSE_MANAGEMENT,
  "/(tenant)/(admin)/rooms":         FEATURE_KEYS.TIMETABLE,
  "/(tenant)/(admin)/staff-attendance": FEATURE_KEYS.ATTENDANCE,
  "/(tenant)/(admin)/attendance-devices": FEATURE_KEYS.ATTENDANCE,
  "/(tenant)/(admin)/grading":       FEATURE_KEYS.RESULT_RELEASE,
  "/(tenant)/(admin)/timetable":     FEATURE_KEYS.TIMETABLE,
  "/(tenant)/(admin)/fees":          FEATURE_KEYS.FEE_STRUCTURE,
  "/(tenant)/(admin)/idcards":       FEATURE_KEYS.ID_CARDS,
  "/(tenant)/(admin)/elections":     FEATURE_KEYS.VOTING,
  "/(tenant)/(admin)/news":          FEATURE_KEYS.NEWS_UPDATES,
  "/(tenant)/(admin)/paystack":      FEATURE_KEYS.PAYSTACK_CONFIG,
  "/(tenant)/(admin)/payment-gateway": FEATURE_KEYS.PAYSTACK_CONFIG,
  "/(tenant)/(admin)/transfers":     FEATURE_KEYS.FEE_STRUCTURE,
  // Parent
  "/(tenant)/(parent)/results":      FEATURE_KEYS.RESULTS,
  "/(tenant)/(parent)/report-cards": FEATURE_KEYS.RESULTS,
  "/(tenant)/(parent)/payments":     FEATURE_KEYS.PAYMENTS,
  "/(tenant)/(parent)/attendance":   FEATURE_KEYS.ATTENDANCE,
  "/(tenant)/(parent)/calendar":     FEATURE_KEYS.CALENDAR,
  "/(tenant)/(parent)/messages":     FEATURE_KEYS.PARENT_PORTAL,
  "/(tenant)/(lecturer)/messages":   FEATURE_KEYS.PARENT_PORTAL,
};

/** Evaluates whether a route/feature is permitted by Master entitlements AND campus preferences. */
export function isFeatureEnabledForTenant(
  tenant: TenantInfo | null,
  featureKey?: string | null,
): boolean {
  if (!featureKey || !tenant || !tenant.featuresLoaded) return true;
  if (tenant.disabledModules?.includes(featureKey)) return false;
  return tenant.features.includes(featureKey);
}

/** Resolves the required feature key for an Expo Router segments tuple inside /(tenant)/. */
export function featureKeyForTenantSegments(segments: string[]): string | null {
  if (segments.length < 3) return null;
  const fullPath = "/" + segments.join("/");
  if (ROUTE_FEATURE_MAP[fullPath]) return ROUTE_FEATURE_MAP[fullPath];
  // Handle nested routes like /(tenant)/(admin)/students/[id]
  const baseThree = "/" + segments.slice(0, 3).join("/");
  return ROUTE_FEATURE_MAP[baseThree] ?? null;
}
